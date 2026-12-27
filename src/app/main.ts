// The S.I.M.S. app: the house, its widgets and the editor on a page of their
// own in Home Assistant's sidebar, laid out like the M.A.S.H. app. The card's
// own elements do the drawing; the page connects them to Home Assistant,
// keeps the house in the app's storage and gives them a header and tabs.
import '#/app/app.css'
import '#/main.tsx'
import { HomeConnection } from '#/app/connection.ts'
import { openMoreInfo, updateMoreInfo } from '#/app/moreInfo.ts'
import { defineShims } from '#/app/shims.ts'
import { prepared } from '#/main.tsx'
import { ROOM_VIEW_COUNT } from '#/lib/roomViews.ts'
import { drawRoom, NO_3D } from '#/prerender/draw.tsx'
import { onRedrawAll, onRedrawRoom, setDrawings, type RoomDrawing } from '#/prerender/progress.ts'
import { backgroundOf } from '#/lib/background.ts'
import type { CardConfig, HomeAssistant } from '#/types.ts'

defineShims()

type CardElement = HTMLElement & { setConfig: (config: CardConfig) => void; hass: HomeAssistant }
type EditorElement = CardElement & { openOnStart: boolean }

const view = document.getElementById('view')!
const status = document.getElementById('status')!
const editButton = document.getElementById('edit-house') as HTMLButtonElement

let hass: HomeAssistant | null = null
let house: CardConfig | null = null
let houseCard: CardElement | null = null
let editor: EditorElement | null = null
const live = new Set<CardElement>()

// ------------------------------------------------------------ saving

let saveTimer: ReturnType<typeof setTimeout> | undefined
let unsaved: CardConfig | null = null

// The house can run to megabytes with imported models, so it travels
// compressed, through Home Assistant's ingress, to about a third.
async function packed(json: string): Promise<RequestInit> {
  if (typeof CompressionStream === 'undefined') return { headers: { 'Content-Type': 'application/json' }, body: json }
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))
  return {
    headers: { 'Content-Type': 'application/octet-stream', 'X-Sims-Gzip': '1' },
    body: await new Response(stream).blob(),
  }
}

async function flushSave() {
  clearTimeout(saveTimer)
  const config = unsaved
  if (!config) return
  unsaved = null
  const r = await fetch('api/house', { method: 'PUT', ...(await packed(JSON.stringify(config))) }).catch(
    () => ({ ok: false }) as Response,
  )
  if (!r.ok) {
    unsaved ??= config
    toast('Could not save the house. Trying again…', true)
    saveTimer = setTimeout(() => void flushSave(), 5000)
    return
  }
  saved = config
  redrawSoon()
}

// ------------------------------------------------------------ pre-drawn rooms

// Each room's line drawing is drawn again, out of sight, a little after the
// house is saved, for room cards to show at once. Only rooms the app says
// have changed are drawn, one at a time, and a save in the middle starts the
// round over once it is done. See src/prerender.
let saved: CardConfig | null = null
let redrawTimer: ReturnType<typeof setTimeout> | undefined
let drawing = false
let again = false
// Every room, drawn or not, asked for from the settings.
let everyRoom = false
let shown: RoomDrawing[] = []

// Tells the settings how each room stands.
let busyNow = false
function tell(rooms: RoomDrawing[], busy: boolean) {
  shown = rooms
  busyNow = busy
  setDrawings({ rooms, busy, paused: busy && document.visibilityState !== 'visible' })
}

// A browser draws nothing on a page out of sight, so the drawing waits for
// it to come back, and the settings say so meanwhile.
const inSight = () => document.visibilityState === 'visible'
function whenInSight(): Promise<void> {
  if (inSight()) return Promise.resolve()
  return new Promise(done => {
    const look = () => {
      if (!inSight()) return
      document.removeEventListener('visibilitychange', look)
      done()
    }
    document.addEventListener('visibilitychange', look)
  })
}
document.addEventListener('visibilitychange', () => tell(shown, busyNow))
function mark(id: string, state: RoomDrawing['state'], reason?: string) {
  tell(
    shown.map(r => (r.id === id ? { id: r.id, name: r.name, state, reason } : r)),
    true,
  )
}

// Drawing a room holds the page up, so rooms are only drawn by themselves
// once the page has been left alone for a while, and not as it opens.
const QUIET_MS = 30_000
let touched = performance.now()
for (const type of ['pointermove', 'pointerdown', 'wheel', 'touchmove', 'keydown'])
  window.addEventListener(type, () => (touched = performance.now()), { capture: true, passive: true })
const quiet = () => performance.now() - touched >= QUIET_MS
// Ends early when the round is to start over, as for a room asked for by hand.
async function whenQuiet() {
  while (!quiet() && !again) await new Promise(done => setTimeout(done, 500))
}
// Thrown to leave a room half drawn once the page is in use again.
class InUse extends Error {}

// This page, to the app, which shares the drawing between open pages so two
// never draw the same room at once.
const DRAWER = Math.random().toString(36).slice(2)
// Whether a room was left to another page this round, to look again after.
let leftToOthers = false
// How long to wait before looking again at rooms another page is drawing.
const OTHERS_MS = 60_000

onRedrawAll(() => {
  everyRoom = true
  clearTimeout(redrawTimer)
  void redraw()
})

// Rooms asked for one at a time from the settings, drawn changed or not.
const asked = new Set<string>()
onRedrawRoom(room => {
  asked.add(room)
  if (shown.some(r => r.id === room && r.state !== 'drawing')) mark(room, 'waiting')
  clearTimeout(redrawTimer)
  void redraw()
})
const REDRAW_AFTER_MS = 4000
const UPLOAD_MS = 60_000

// Writes why a room could not be drawn to the app's log.
function report(room: string, reason: string) {
  void fetch('api/pictures/failed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ room, reason }),
  }).catch(() => {})
}

function redrawSoon() {
  clearTimeout(redrawTimer)
  redrawTimer = setTimeout(() => void redraw(), REDRAW_AFTER_MS)
}

const base64Of = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

async function redraw() {
  if (drawing) {
    again = true
    return
  }
  const from = saved ?? house
  if (!hass || !from) return redrawSoon()
  drawing = true
  again = false
  try {
    const { stale: out, wanted } = (await (await fetch('api/pictures')).json()) as {
      stale: string[]
      wanted: string[]
    }
    const rooms = from.rooms ?? []
    // Rooms asked for by hand come first and wait for nothing. Of the rest,
    // only those a line drawing card shows are worth drawing.
    const byHand = new Set(rooms.map(r => r.id).filter(id => everyRoom || asked.has(id)))
    const stale = [
      ...byHand,
      ...rooms.map(r => r.id).filter(id => !byHand.has(id) && out.includes(id) && wanted.includes(id)),
    ]
    everyRoom = false
    asked.clear()
    tell(
      rooms.map(r => ({
        id: r.id,
        name: r.name ?? r.id,
        state: stale.includes(r.id) ? 'waiting' : out.includes(r.id) ? 'unused' : 'drawn',
      })),
      stale.length > 0,
    )
    if (stale.length === 0) return
    const { stamp } = (await (await fetch('api/house/stamp')).json()) as { stamp: number }
    const ready = prepared(from)
    for (const room of stale) {
      if (again) break
      if (!byHand.has(room)) await whenQuiet()
      if (again) break
      await whenInSight()
      if (again) break
      // Another open page of the app drawing it already: that one does it,
      // and this one looks again once its own round is done.
      const claimed = await fetch(`api/pictures/${encodeURIComponent(room)}/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ by: DRAWER }),
      }).catch(() => null)
      if (claimed?.status === 409) {
        mark(room, 'elsewhere')
        leftToOthers = true
        continue
      }
      mark(room, 'drawing')
      let reason = 'The room is no longer in the house'
      let detail = ''
      let left = false
      const drawn = await drawRoom(hass, ready, room, view => {
        if (!byHand.has(room) && !quiet()) throw new InUse()
        tell(
          shown.map(r => (r.id === room ? { ...r, view: view + 1, views: ROOM_VIEW_COUNT } : r)),
          true,
        )
      }).catch((error: unknown) => {
        left = error instanceof InUse
        reason = error instanceof Error ? error.message : String(error)
        detail = error instanceof Error ? (error.stack ?? '') : ''
        return null
      })
      if (left) {
        mark(room, 'waiting')
        again = true
        break
      }
      if (!drawn) {
        mark(room, 'failed', reason)
        // With no 3D views to be had, no other room can be drawn either.
        if (reason === NO_3D) {
          for (const r of shown) if (r.state === 'waiting') mark(r.id, 'failed', NO_3D)
          void fetch('api/pictures/failed', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ room, reason }),
          }).catch(() => {})
          break
        }
        // Written to the app's log as well, where it can be looked into.
        void fetch('api/pictures/failed', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ room, reason: `${reason}\n${detail}` }),
        }).catch(() => {})
        continue
      }
      let r: Response
      try {
        // Each view on its own, then what the card needs to know, which
        // makes the room's pictures count as drawn.
        const send = async (path: string, body: object) =>
          fetch(`api/pictures/${encodeURIComponent(room)}${path}`, {
            method: 'PUT',
            // A send that never finishes must not hold up the rest.
            signal: AbortSignal.timeout(UPLOAD_MS),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ stamp, ...body }),
          })
        r = new Response(null, { status: 200 })
        for (const [view, pictures] of drawn.views.entries()) {
          r = await send(`/view/${view}`, {
            ink: await base64Of(pictures.ink),
            mask: await base64Of(pictures.mask),
          })
          if (!r.ok) break
        }
        if (r.ok) r = await send('', { meta: drawn.meta })
      } catch (error) {
        const why = `The pictures could not be sent: ${error instanceof Error ? error.message : String(error)}`
        mark(room, 'failed', why)
        report(room, why)
        continue
      }
      // Saved again in the meantime: the round after this one draws it.
      if (r.status === 409) {
        mark(room, 'waiting')
        again = true
        break
      }
      if (!r.ok) report(room, `The app refused the pictures (${r.status})`)
      mark(room, r.ok ? 'drawn' : 'failed', r.ok ? undefined : `The app refused the pictures (${r.status})`)
    }
  } catch (error) {
    // Tried again on the next save. A room left drawing says what stopped it.
    const why = `Drawing stopped: ${error instanceof Error ? error.message : String(error)}`
    for (const r of shown)
      if (r.state === 'drawing') {
        mark(r.id, 'failed', why)
        report(r.id, why)
      }
  } finally {
    drawing = false
    tell(shown, false)
    if (again) redrawSoon()
    else if (leftToOthers) {
      leftToOthers = false
      clearTimeout(redrawTimer)
      redrawTimer = setTimeout(() => void redraw(), OTHERS_MS)
    }
  }
}

function changed(config: CardConfig) {
  house = config
  unsaved = config
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void flushSave(), 800)
}

window.addEventListener('pagehide', () => {
  if (unsaved) navigator.sendBeacon?.('api/house', new Blob([JSON.stringify(unsaved)], { type: 'application/json' }))
})

// ------------------------------------------------------------ views

function make<T extends CardElement>(tag: string) {
  const element = document.createElement(tag) as T
  element.setConfig(house!)
  if (hass) element.hass = hass
  live.add(element)
  return element
}

function forget(element: CardElement | null) {
  if (element) live.delete(element)
}

// The house stays on the page while another tab shows, only hidden, so
// going back to it does not load the whole house again.
let stage: HTMLElement | null = null
let panel: HTMLElement | null = null

// The house takes the height of the window below the header, kept so as
// the window or the header changes size.
function fitHouse() {
  if (!stage || stage.hidden) return
  const top = stage.getBoundingClientRect().top + window.scrollY
  const bottom = parseFloat(getComputedStyle(document.querySelector('.page')!).paddingBottom) || 0
  stage.style.setProperty('--top-h', `${Math.round(top + bottom)}px`)
}
window.addEventListener('resize', fitHouse)
new ResizeObserver(fitHouse).observe(document.querySelector('.top')!)

function showHouse() {
  forget(editor)
  editor = null
  panel?.remove()
  panel = null
  if (!houseCard) {
    houseCard = make<CardElement>('diorama-card')
    stage = document.createElement('section')
    stage.className = 'house'
    stage.append(houseCard)
    view.replaceChildren(stage)
    fitHouse()
  } else houseCard.setConfig(house!)
  const background = backgroundOf(house!.background, true)
  stage!.style.background = background ?? ''
  stage!.hidden = false
  fitHouse()
}

// Back to the house once the editor has closed. The editor takes its own
// entry off the history as it closes, so this waits for that step back to
// land first. Going to the house before it would have the step back land
// on Edit house again and open the editor straight back up.
function backToHouse() {
  let done = false
  const go = () => {
    if (done) return
    done = true
    window.removeEventListener('popstate', go)
    history.replaceState(history.state, '', '#house')
    route()
  }
  window.addEventListener('popstate', go)
  setTimeout(go, 400)
}

function showSettings(openEditor = false) {
  forget(editor)
  panel?.remove()
  if (stage) stage.hidden = true
  if (!houseCard) view.replaceChildren()
  const element = document.createElement('diorama-card-editor') as EditorElement
  element.openOnStart = openEditor
  element.setConfig(house!)
  if (hass) element.hass = hass
  live.add(element)
  editor = element
  element.addEventListener('config-changed', event => {
    changed((event as CustomEvent<{ config: CardConfig }>).detail.config)
  })
  element.addEventListener('editor-closed', () => {
    void flushSave()
    if (openEditor) backToHouse()
  })
  panel = document.createElement('section')
  panel.className = 'settings'
  panel.append(element)
  view.append(panel)
}

function route() {
  if (!house) return
  const tab = location.hash.replace('#', '') || 'house'
  for (const link of document.querySelectorAll<HTMLAnchorElement>('.tabs a'))
    link.classList.toggle('active', link.dataset.tab === (tab === 'edit' ? 'house' : tab))
  if (tab === 'settings') showSettings()
  else if (tab === 'edit') showSettings(true)
  else showHouse()
}

window.addEventListener('hashchange', route)
editButton.addEventListener('click', () => {
  if (location.hash === '#edit') route()
  else location.hash = '#edit'
})

// A tap on a device opens its details, which Home Assistant would show on a
// dashboard.
window.addEventListener('hass-more-info', event => {
  const id = (event as CustomEvent<{ entityId?: string }>).detail?.entityId
  if (id && hass) openMoreInfo(hass, id)
})

// ------------------------------------------------------------ toast

let toastTimer: ReturnType<typeof setTimeout> | undefined
function toast(message: string, bad = false) {
  const box = document.getElementById('toast')!
  box.textContent = message
  box.className = `show${bad ? ' bad' : ''}`
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (box.className = ''), bad ? 5000 : 2500)
}
window.addEventListener('hass-notification', event => {
  const message = (event as CustomEvent<{ message?: string }>).detail?.message
  if (message) toast(message)
})

// ------------------------------------------------------------ start

async function start() {
  // Asked for at once, to come in while the page connects.
  const asking = fetch('api/house').catch(() => null)
  const connection = new HomeConnection()
  try {
    await connection.start()
  } catch {
    status.textContent = 'S.I.M.S. could not reach Home Assistant. Check the app is running, then reload.'
    return
  }
  connection.onChange(next => {
    hass = next
    for (const element of live) element.hass = next
    updateMoreInfo(next)
  })
  const r = await asking
  if (!r?.ok) {
    status.textContent = 'S.I.M.S. could not load the house.'
    return
  }
  const { config } = (await r.json()) as { config: CardConfig }
  house = config
  saved = config
  if (!house.rooms?.length && !location.hash) location.hash = '#edit'
  route()
  // Rooms drawn by an older version, or changed while the page was closed.
  redrawSoon()
}

void start()
