import type { RootState } from '@react-three/fiber'
import Card from '#/Card.tsx'
import { decorationKind } from '#/decoration/catalog.ts'
import { FLAT_HEIGHT, FLAT_WIDTH, type FlatMeta, type FlatPiece } from '#/flat/meta.ts'
import { ReactHost } from '#/host.tsx'
import { takeLayers, type Layers } from '#/scene/layers.ts'
import { LIGHT_GLOW_COLOR } from '#/theme.ts'
import type { CardConfig, EntityState, HomeAssistant } from '#/types.ts'

// Draws a room as its room card shows it as a line drawing, in a view out of
// sight, and takes it apart for the pre-drawn card: the ink, which piece
// stands where, and where each label points. Everything a device switches
// on is drawn off, as the card lays each one's fill under the ink itself.

// The devices drawn off, by their domain, and what off is for each.
const OFF: Record<string, string> = {
  light: 'off',
  switch: 'off',
  input_boolean: 'off',
  fan: 'off',
  media_player: 'off',
  vacuum: 'docked',
}

// How long a room may take to come in before it is left undrawn.
const ROOM_MS = 60_000

type Job = { config: CardConfig; take: (three: RootState) => void }

class PrerenderHost extends ReactHost<Job> {
  setConfig(job: Job) {
    this._config = job
    this.render()
  }

  protected view() {
    const job = this._config
    if (!job || !this._hass) return null
    return <Card hass={this._hass} config={job.config} take={job.take} />
  }
}
const TAG = 'sims-prerender'
if (!customElements.get(TAG)) customElements.define(TAG, PrerenderHost)

// The connection, with every device that switches on said to be off.
function allOff(hass: HomeAssistant): HomeAssistant {
  const states: Record<string, EntityState> = {}
  for (const [id, entity] of Object.entries(hass.states)) {
    const off = OFF[id.split('.')[0]]
    states[id] = off ? { ...entity, state: off } : entity
  }
  return { ...hass, states }
}

export type Drawn = { meta: FlatMeta; ink: Blob; mask: Blob }

// `house` is ready to draw, as `prepared` leaves it.
export async function drawRoom(hass: HomeAssistant, house: CardConfig, roomId: string): Promise<Drawn | null> {
  const room = house.rooms?.find(r => r.id === roomId)
  if (!room) return null
  const inRoom = (house.decorations ?? []).filter(d => d.room === roomId)
  const deviceOf = new Map<string, string>()
  for (const device of house.devices ?? [])
    for (const id of device.decorations ?? []) deviceOf.set(id, device.entity_id)
  // The pieces the card colors in: those behind a device, and those left on.
  const numbered = inRoom.filter(d => deviceOf.has(d.id) || d.rest?.on)
  const devices = (house.devices ?? [])
    .map(d => ({ entity: d.entity_id, pieces: (d.decorations ?? []).filter(id => inRoom.some(p => p.id === id)) }))
    .filter(d => d.pieces.length > 0)

  // A light left on with no device is drawn off too.
  const { aspect_ratio: _, aspect_ratio_mobile: __, side_panel: ___, ...rest } = house
  const config: CardConfig = {
    ...rest,
    fixed_room: roomId,
    callouts: false,
    drawing: true,
    aspect_ratio: `${FLAT_WIDTH}:${FLAT_HEIGHT}`,
    aspect_ratio_mobile: `${FLAT_WIDTH}:${FLAT_HEIGHT}`,
    decorations: (house.decorations ?? []).map(d =>
      d.rest?.on && decorationKind(d.kind)?.expresses.includes('color') ? { ...d, rest: { ...d.rest, on: false } } : d,
    ),
  }

  const host = document.createElement(TAG) as PrerenderHost & { hass: HomeAssistant }
  host.style.cssText = `position:fixed;left:-${FLAT_WIDTH * 2}px;top:0;width:${FLAT_WIDTH}px;pointer-events:none`
  // Anything that goes wrong on the page while it draws, to say why it failed.
  const seen: string[] = []
  const heard = (e: ErrorEvent | PromiseRejectionEvent) => {
    const error = 'error' in e ? e.error : e.reason
    seen.push(String(error instanceof Error ? error.message : (error ?? (e as ErrorEvent).message)))
  }
  window.addEventListener('error', heard)
  window.addEventListener('unhandledrejection', heard)
  const stateOf = (el: HTMLElement) => {
    const canvas = el.shadowRoot?.querySelector('canvas')
    const parts = [canvas ? `view ${canvas.width}x${canvas.height}` : 'no view', `${el.clientWidth}px wide`]
    if (seen.length) parts.push(`errors: ${seen.slice(0, 3).join(' | ')}`)
    return parts.join(', ')
  }
  let layers: Layers
  try {
    layers = await new Promise<Layers>((done, fail) => {
      const timer = setTimeout(() => fail(new Error(`The room took too long to draw (${stateOf(host)})`)), ROOM_MS)
      let taken = false
      host.hass = allOff(hass)
      host.setConfig({
        config,
        take: three => {
          if (taken) return
          taken = true
          clearTimeout(timer)
          takeLayers(
            three,
            numbered.map(d => d.id),
            devices,
          ).then(done, fail)
        },
      })
      document.body.append(host)
    })
  } finally {
    host.remove()
    window.removeEventListener('error', heard)
    window.removeEventListener('unhandledrejection', heard)
  }

  const pieces: FlatPiece[] = numbered.flatMap((d, i) => {
    const at = layers.pieces[i + 1]
    if (!at) return []
    const kind = decorationKind(d.kind)
    return [
      {
        n: i + 1,
        id: d.id,
        entity: deviceOf.get(d.id),
        fill: d.drawing_fill,
        light: kind?.expresses.includes('color') ?? false,
        color: d.light_color ?? LIGHT_GLOW_COLOR,
        rest: deviceOf.has(d.id) ? undefined : d.rest,
        ...at,
      },
    ]
  })
  return {
    meta: {
      width: layers.width,
      height: layers.height,
      room: roomId,
      name: room.name ?? '',
      pieces,
      anchors: layers.anchors,
    },
    ink: layers.ink,
    mask: layers.mask,
  }
}
