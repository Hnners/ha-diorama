import type { RootState } from '@react-three/fiber'
import Card from '#/Card.tsx'
import { decorationKind } from '#/decoration/catalog.ts'
import { FLAT_HEIGHT, FLAT_WIDTH, type FlatMeta, type FlatPiece } from '#/flat/meta.ts'
import { ReactHost } from '#/host.tsx'
import { nearestView, ROOM_VIEW_COUNT } from '#/lib/roomViews.ts'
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
const TICK_MS = 250
// How long the camera may take to swing round to the next view and settle.
const VIEW_MS = 30_000

type Job = { config: CardConfig; take: (three: RootState) => void; turn: number }

class PrerenderHost extends ReactHost<Job> {
  setConfig(job: Job) {
    this._config = job
    this.render()
  }

  protected view() {
    const job = this._config
    if (!job || !this._hass) return null
    return <Card hass={this._hass} config={job.config} take={job.take} turn={job.turn} shot={job.turn} />
  }
}
const TAG = 'sims-prerender'
if (!customElements.get(TAG)) customElements.define(TAG, PrerenderHost)

// The connection, with every device that switches on said to be off, and
// no entity's picture, which the drawing has no use for.
function allOff(hass: HomeAssistant): HomeAssistant {
  const states: Record<string, EntityState> = {}
  for (const [id, entity] of Object.entries(hass.states)) {
    const off = OFF[id.split('.')[0]]
    const { entity_picture: _, entity_picture_local: __, ...attributes } = entity.attributes
    states[id] = { ...entity, ...(off && { state: off }), attributes }
  }
  return { ...hass, states }
}

// Whether a picture comes from this page's own site, which is the only kind
// a view can be read back with. One from anywhere else is left out of the
// drawing, or the browser would refuse to give up any of it.
function ownPicture(address: string) {
  if (address.startsWith('data:') || address.startsWith('blob:')) return true
  try {
    return new URL(address, location.href).origin === location.origin
  } catch {
    return false
  }
}

// Each of the room's eight views, in order: its ink and mask.
export type Drawn = { meta: FlatMeta; views: { ink: Blob; mask: Blob }[] }

// Said when the browser will not start a 3D view, which no room can be
// drawn without. A browser stops giving them to a page that has started
// and dropped too many, or after its graphics driver stumbled, until it is
// closed and opened again.
export const NO_3D = 'The browser would not start a 3D view. Close it fully, open it again and redraw.'

// Whether the browser will start a 3D view now. The one tried is let go of
// at once, so it does not count against the page.
export function canDraw3d(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2')
  if (!gl) return false
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return true
}

// Lets go of a view's 3D context at once, rather than whenever the page
// gets round to it, so drawing room after room never piles them up.
function letGo(host: HTMLElement) {
  const canvas = host.shadowRoot?.querySelector('canvas')
  const gl = canvas?.getContext('webgl2') ?? null
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
}

// `house` is ready to draw, as `prepared` leaves it.
// `onView` is told each view as it is begun, from 0.
export async function drawRoom(
  hass: HomeAssistant,
  house: CardConfig,
  roomId: string,
  onView?: (view: number) => void,
): Promise<Drawn | null> {
  const room = house.rooms?.find(r => r.id === roomId)
  if (!room) return null
  if (!canDraw3d()) throw new Error(NO_3D)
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
    decorations: (house.decorations ?? []).map(d => {
      let piece = d
      if (piece.rest?.on && decorationKind(piece.kind)?.expresses.includes('color'))
        piece = { ...piece, rest: { ...piece.rest, on: false } }
      if (piece.image && !ownPicture(piece.image)) {
        const { image: _, ...rest } = piece
        piece = rest
      }
      return piece
    }),
  }

  const host = document.createElement(TAG) as PrerenderHost & { hass: HomeAssistant }
  // On the screen, where a browser lays out and draws everything, but not
  // to be seen: wholly see-through and behind the page.
  host.style.cssText = `position:fixed;left:0;top:0;width:${FLAT_WIDTH}px;opacity:0;pointer-events:none;z-index:-1`
  // Anything that goes wrong on the page while it draws, to say why it failed.
  const seen: string[] = []
  const heard = (e: ErrorEvent | PromiseRejectionEvent) => {
    const error = 'error' in e ? e.error : e.reason
    seen.push(String(error instanceof Error ? error.message : (error ?? (e as ErrorEvent).message)))
  }
  window.addEventListener('error', heard)
  window.addEventListener('unhandledrejection', heard)
  // And what is said to the console, where three and React report trouble.
  const said = { error: console.error, warn: console.warn }
  console.error = (...args: unknown[]) => {
    seen.push(`error: ${args.map(String).join(' ').slice(0, 300)}`)
    said.error(...args)
  }
  console.warn = (...args: unknown[]) => {
    seen.push(`warn: ${args.map(String).join(' ').slice(0, 300)}`)
    said.warn(...args)
  }
  const stateOf = (el: HTMLElement) => {
    const canvas = el.shadowRoot?.querySelector('canvas')
    // The size of each box down to the view, to tell where it lost its size.
    const boxes: string[] = []
    let at: Element | null | undefined = el.shadowRoot?.querySelector('div')
    while (at && boxes.length < 12) {
      boxes.push(`${at.tagName.toLowerCase()} ${at.clientWidth}x${at.clientHeight}`)
      at = at.firstElementChild?.tagName === 'STYLE' ? at.firstElementChild.nextElementSibling : at.firstElementChild
    }
    const parts = [
      canvas ? `view ${canvas.width}x${canvas.height}` : 'no view',
      `${el.clientWidth}px wide`,
      `page ${document.visibilityState}`,
      `boxes: ${boxes.join(' > ')}`,
    ]
    if (seen.length) parts.push(`said: ${seen.slice(0, 6).join(' | ')}`)
    return parts.join(', ')
  }
  const taken: Layers[] = []
  try {
    // The room is built once and turned to each view in turn, which is far
    // quicker than building it again for each.
    for (let view = 0; view < ROOM_VIEW_COUNT; view++) {
      onView?.(view)
      taken.push(
        await new Promise<Layers>((done, fail) => {
          // Only time the page is in sight counts: a browser draws nothing on
          // a page that is not, so a room waits rather than runs out of time.
          // The first view waits for the room to be built, the rest only for
          // the camera to swing round.
          const limit = view === 0 ? ROOM_MS : VIEW_MS
          let spent = 0
          const timer = setInterval(() => {
            if (document.visibilityState !== 'visible') return
            spent += TICK_MS
            if (spent < limit) return
            clearInterval(timer)
            clearInterval(refused)
            fail(new Error(`The room took too long to draw (${stateOf(host)})`))
          }, TICK_MS)
          // A view the browser would not start is given up on at once.
          const refused = setInterval(() => {
            if (!seen.some(m => /WebGL context/i.test(m))) return
            clearInterval(refused)
            clearInterval(timer)
            fail(new Error(NO_3D))
          }, 250)
          let got = false
          host.hass = allOff(hass)
          host.setConfig({
            config,
            turn: view,
            // The time limit still runs while it is taken apart, so nothing
            // there can leave the room waiting for ever, and anything that
            // goes wrong says so.
            take: three => {
              if (got) return
              got = true
              clearInterval(refused)
              const settle =
                <T,>(then: (value: T) => void) =>
                (value: T) => {
                  clearInterval(timer)
                  then(value)
                }
              try {
                takeLayers(
                  three,
                  numbered.map(d => d.id),
                  devices,
                ).then(settle(done), settle(fail))
              } catch (error) {
                settle(fail)(error)
              }
            },
          })
          if (!host.isConnected) document.body.append(host)
        }),
      )
    }
  } finally {
    letGo(host)
    host.remove()
    window.removeEventListener('error', heard)
    window.removeEventListener('unhandledrejection', heard)
    console.error = said.error
    console.warn = said.warn
  }

  const pieces: FlatPiece[] = numbered.map((d, i) => {
    const kind = decorationKind(d.kind)
    return {
      n: i + 1,
      id: d.id,
      entity: deviceOf.get(d.id),
      fill: d.drawing_fill,
      // A light, or a piece with a light behind it, as a tree's lights.
      light: (kind?.expresses.includes('color') ?? false) || (deviceOf.get(d.id)?.startsWith('light.') ?? false),
      color: d.light_color ?? LIGHT_GLOW_COLOR,
      rest: deviceOf.has(d.id) ? undefined : d.rest,
    }
  })
  return {
    meta: {
      width: taken[0].width,
      height: taken[0].height,
      room: roomId,
      name: room.name ?? '',
      pieces,
      views: taken.map(layers => ({ at: layers.pieces, anchors: layers.anchors })),
      start: nearestView(room.camera),
    },
    views: taken.map(layers => ({ ink: layers.ink, mask: layers.mask })),
  }
}
