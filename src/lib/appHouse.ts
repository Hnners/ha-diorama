import type { CardConfig, HomeAssistant } from '#/types.ts'

// The house as the S.I.M.S. app keeps it, for the room cards on Home
// Assistant's dashboards. The app is reached through ingress, the way its
// own sidebar page is: Home Assistant hands any signed-in user a session for
// it, so the house travels only to people who can open the dashboard. Every
// room card on a page shares one copy, and the app is asked now and then
// whether it has changed, so a room edited in the app shows on the next look.

// Put at the head of the card's script by the app as it copies it into
// Home Assistant: the app's slug and its ingress address.
declare global {
  var __SIMS_APP: { slug?: string; ingress?: string } | undefined
}

// The slug the app has when it is added from its own repository, for a
// script that arrived some other way.
const DEFAULT_SLUG = 'fe2f8653_sims'
// How often the app is asked whether the house has changed, while a room
// card is on screen.
const CHECK_MS = 30_000
// How often the session is checked to be still good, as Home Assistant's own
// ingress pages do.
const SESSION_CHECK_MS = 60_000

type Supervisor = { type: 'supervisor/api'; endpoint: string; method: 'get' | 'post'; data?: unknown }

function ask<T>(hass: HomeAssistant, message: Supervisor): Promise<T> {
  if (!hass.callWS) return Promise.reject(new Error('This dashboard cannot talk to Home Assistant'))
  return hass.callWS<T>(message as unknown as Record<string, unknown>)
}

let ingress: Promise<string> | null = null

// Where the app answers, ending in a slash.
function ingressOf(hass: HomeAssistant): Promise<string> {
  const known = globalThis.__SIMS_APP?.ingress
  if (known) return Promise.resolve(known.endsWith('/') ? known : `${known}/`)
  ingress ??= ask<{ ingress_url: string }>(hass, {
    type: 'supervisor/api',
    endpoint: `/addons/${globalThis.__SIMS_APP?.slug ?? DEFAULT_SLUG}/info`,
    method: 'get',
  }).then(
    info => info.ingress_url,
    error => {
      ingress = null
      throw error
    },
  )
  return ingress
}

let session: string | null = null
let sessionAt = 0

// A session for the app's ingress, in the cookie Home Assistant reads it
// from, made when there is none or the last one has lapsed.
async function ensureSession(hass: HomeAssistant) {
  if (session && Date.now() - sessionAt < SESSION_CHECK_MS) return
  if (session) {
    try {
      await ask(hass, {
        type: 'supervisor/api',
        endpoint: '/ingress/validate_session',
        method: 'post',
        data: { session },
      })
      sessionAt = Date.now()
      return
    } catch {
      session = null
    }
  }
  const made = await ask<{ session: string }>(hass, {
    type: 'supervisor/api',
    endpoint: '/ingress/session',
    method: 'post',
  })
  session = made.session
  sessionAt = Date.now()
  const secure = location.protocol === 'https:' ? ';Secure' : ''
  document.cookie = `ingress_session=${session};path=/api/hassio_ingress/;SameSite=Strict${secure}`
}

async function fromApp<T>(hass: HomeAssistant, path: string): Promise<T> {
  const base = await ingressOf(hass)
  await ensureSession(hass)
  let r = await fetch(base + path, { credentials: 'same-origin', cache: 'no-store' })
  // A session Home Assistant has let go of in the meantime: one more try,
  // with a new one.
  if (r.status === 401 || r.status === 403) {
    session = null
    await ensureSession(hass)
    r = await fetch(base + path, { credentials: 'same-origin', cache: 'no-store' })
  }
  if (!r.ok) throw new Error(`The S.I.M.S. app answered ${r.status}`)
  return (await r.json()) as T
}

export type HouseState = { house: CardConfig | null; error: string | null }

let state: HouseState = { house: null, error: null }
let stamp: number | null = null
let loading: Promise<void> | null = null
let latest: HomeAssistant | null = null
const listeners = new Set<(state: HouseState) => void>()
let timer: ReturnType<typeof setInterval> | undefined

function tell(next: HouseState) {
  state = next
  for (const listener of listeners) listener(state)
}

async function load(hass: HomeAssistant) {
  try {
    const { stamp: now } = await fromApp<{ stamp: number }>(hass, 'api/house/stamp')
    if (state.house && now === stamp) return
    const { config } = await fromApp<{ config: CardConfig }>(hass, 'api/house')
    stamp = now
    tell({ house: config, error: null })
  } catch (error) {
    // A house already in hand stays on screen through a passing failure.
    if (!state.house) tell({ house: null, error: error instanceof Error ? error.message : String(error) })
  }
}

function refresh() {
  if (!latest || loading) return loading ?? Promise.resolve()
  loading = load(latest).finally(() => {
    loading = null
  })
  return loading
}

// The house, loaded once for every room card and fetched again when the app
// says it has changed. Returns the way to stop listening.
export function watchHouse(hass: HomeAssistant, listener: (state: HouseState) => void): () => void {
  latest = hass
  listeners.add(listener)
  listener(state)
  void refresh()
  if (!timer) {
    timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, CHECK_MS)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      clearInterval(timer)
      timer = undefined
    }
  }
}

// Kept up to date with the newest connection, which the cards are handed
// again and again.
export function keepHass(hass: HomeAssistant) {
  latest = hass
}

// The house once, for the card picker and the card's settings.
export async function houseOnce(hass: HomeAssistant): Promise<CardConfig> {
  latest = hass
  if (!state.house) await refresh()
  if (!state.house) throw new Error(state.error ?? 'The S.I.M.S. app has no house yet')
  return state.house
}
