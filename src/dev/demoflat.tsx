// The demo flat with made up devices, without Home Assistant, for the
// README's screenshots. Served by the dev server, never built into the card:
//
//   http://localhost:5173/src/dev/demoflat.html
//
// Query parameters: `flip=light.bedroom,cover.hall_blind` starts those
// entities on, open or unlocked; `camera=x,y,z,tx,ty,tz` overrides the
// opening view; `sun=6` puts the sun at that elevation in degrees, so the
// room can be shot at dusk; `light` uses Home Assistant's light theme colors
// over a pale page, where it opens on the dark ones over a dark gradient;
// `editor` shows the editor instead of the card; `merge=0` draws every piece
// on its own, to compare against the merged room; `views` gives every room
// a view from above it, where it would have the one worked out for it;
// `fps` counts the frames drawn each second in a corner;
// `first=device` has a click on a device act on it from any room;
// `mobile=1:1` gives the card that aspect ratio while it is narrow, and 16:9
// otherwise; `frame=living,kitchen` has the view of the whole home zoom in
// on those rooms. `single` leaves out the first floor and the floors with it,
// so the card is one with no floors, as every card was before them. `all`
// adds the button that shows every floor at once to the floor switch, and
// `three` adds a second floor that is a copy of the first.
// `follow=me` or `follow=anyone` has the card follow a made up person, or
// the room where someone was last detected, with buttons along the bottom
// to move them from room to room. `room=living` shows that room alone as a
// room card does, with its devices labelled, and `drawing` draws it as a
// line drawing. `hatch=3,6` hatches every color of every piece by hand,
// here as a crosshatch with lines 6 px apart.
// A click on a piece flips its entity, the way Home Assistant would. A cover
// sent to a position runs there at a tenth of its travel every half second.
import { decorationKind, kindColors } from '#/decoration/catalog.ts'
import { screenId } from '#/lib/screen.ts'
import { setMerging } from '#/scene/Merged.tsx'
import type { CardConfig, HomeAssistant } from '#/types.ts'
import { DEMO_AREAS, DEMO_ENTITIES, DEMO_FLAT, DEMO_STATES, flip } from '../../scripts/demoflat.plan.ts'

await import('#/main.tsx')

const params = new URLSearchParams(location.search)
if (params.has('fps')) (await import('./fps.ts')).showFps()
if (params.get('merge') === '0') setMerging(false)
const light = params.has('light')
if (!light) {
  const dark: Record<string, string> = {
    '--primary-text-color': '#e1e1e1',
    '--secondary-text-color': '#9b9b9b',
    '--card-background-color': '#1c1c1c',
    '--secondary-background-color': '#202020',
    '--divider-color': 'rgba(225, 225, 225, 0.12)',
    '--primary-background-color': '#111111',
  }
  for (const [name, value] of Object.entries(dark)) document.documentElement.style.setProperty(name, value)
  document.body.style.background = 'linear-gradient(160deg,#2b2f3a,#151821 60%,#0e0f14) fixed'
}
const states = structuredClone(DEMO_STATES)
for (const id of (params.get('flip') ?? '').split(',')) if (states[id]) flip(states[id])
// `tint=r,g,b` gives every light the demo starts on that color, to judge
// fills and glows by.
const tint = params.get('tint')?.split(',').map(Number)
if (tint)
  for (const id of (params.get('flip') ?? '').split(','))
    if (id.startsWith('light.') && states[id])
      states[id] = { ...states[id], attributes: { ...states[id].attributes, rgb_color: tint, color_mode: 'rgb' } }
// `walls=<height>` stands walls that high round the rooms; just `walls`, 1.2 m.
const sun = Number(params.get('sun'))
if (params.has('sun') && Number.isFinite(sun)) {
  const now = new Date().toISOString()
  states['sun.sun'] = {
    entity_id: 'sun.sun',
    state: sun > 0 ? 'above_horizon' : 'below_horizon',
    attributes: { elevation: sun },
    last_changed: now,
    last_updated: now,
  }
}

// The side panel is built from Home Assistant's own cards, which only exist
// inside Home Assistant, so the page draws the diorama on its own.
const { side_panel: _, ...flat } = DEMO_FLAT
const config: CardConfig = { ...flat, aspect_ratio: `${innerWidth} / ${innerHeight}` }
// `house=/some/file.json` swaps the demo flat for a house saved elsewhere.
const housePath = params.get('house')
if (housePath) Object.assign(config, await (await fetch(`/@fs${housePath}`)).json())
const camera = params.get('camera')?.split(',').map(Number)
if (camera?.length === 6) {
  config.camera = { position: [camera[0], camera[1], camera[2]], target: [camera[3], camera[4], camera[5]] }
}
if (params.has('views')) {
  config.rooms = config.rooms?.map(room => {
    const x = room.points.reduce((sum, p) => sum + p[0], 0) / room.points.length
    const y = room.points.reduce((sum, p) => sum + p[1], 0) / room.points.length
    return { ...room, camera: { position: [x + 2, 7, -y + 5], target: [x, 0, -y] } }
  })
}
const mobile = params.get('mobile')
if (mobile) {
  config.aspect_ratio = '16:9'
  config.aspect_ratio_mobile = mobile
}
const frame = params.get('frame')
if (frame) config.frame_rooms = frame.split(',')
if (params.get('first') === 'device') config.first_click = 'device'
const room = params.get('room')
if (room) config.fixed_room = room
if (params.has('drawing')) config.drawing = true
// `roomhatch=0,0,3,8` hatches every room's floor (the first two) and walls
// (the last two) by hand: lines, then spacing.
const roomHatch = params.get('roomhatch')?.split(',').map(Number)
// `walls` stands walls round the rooms.
if (params.has('walls')) config.walls = { height: Number(params.get('walls')) || 1.2 }
// `tall` with it stands the ones at the back of the home to full height.
if (config.walls && params.has('tall')) config.walls.tall = {}
if (roomHatch)
  config.rooms = config.rooms?.map(room => ({
    ...room,
    hatching: {
      floor: { lines: roomHatch[0], spacing: roomHatch[1] },
      walls: { lines: roomHatch[2], spacing: roomHatch[3] },
    },
  }))
const hatch = params.get('hatch')
if (hatch) {
  const [lines, spacing] = hatch.split(',').map(Number)
  config.decorations = config.decorations?.map(item => {
    const kind = decorationKind(item.kind)
    if (!kind) return item
    const slots = Object.keys(kindColors(kind, item.variant))
    return { ...item, hatching: Object.fromEntries(slots.map(slot => [slot, { lines, spacing }])) }
  })
}
if (params.has('all')) config.all_floors = true
if (params.has('three')) {
  // A second floor that is a copy of the first, to see three floors at once.
  const copy = <T extends { id: string }>(item: T) => ({ ...item, id: `${item.id}_2` })
  const upstairs = new Set(config.rooms?.filter(room => room.floor_id === 'first').map(room => room.id))
  config.floors = [...(config.floors ?? []), { id: 'second', name: 'Second floor', level: 2 }]
  config.rooms = [
    ...(config.rooms ?? []),
    ...(config.rooms ?? []).filter(room => upstairs.has(room.id)).map(room => ({ ...copy(room), floor_id: 'second' })),
  ]
  config.decorations = [
    ...(config.decorations ?? []),
    ...(config.decorations ?? [])
      .filter(item => upstairs.has(item.room))
      .map(item => ({ ...copy(item), room: `${item.room}_2` })),
  ]
}
if (params.has('single')) {
  const kept = new Set(config.rooms?.filter(room => room.floor_id !== 'first').map(room => room.id))
  config.rooms = config.rooms?.filter(room => kept.has(room.id)).map(({ floor_id: _floor, ...room }) => room)
  config.decorations = config.decorations?.filter(item => kept.has(item.room))
  config.devices = config.devices?.filter(device => kept.has(device.room))
  delete config.floors
}

// A person with a phone whose area sensor says which room they are in, as
// Bermuda makes, and a presence sensor in each room, for following.
const follow = params.get('follow')
const entities = structuredClone(DEMO_ENTITIES)
if (follow) {
  const now = new Date().toISOString()
  const add = (entity_id: string, state: string, attributes: Record<string, unknown> = {}) =>
    (states[entity_id] = { entity_id, state, attributes, last_changed: now, last_updated: now })
  add('person.alex', 'home', {
    friendly_name: 'Alex',
    user_id: 'demo-user',
    device_trackers: ['device_tracker.alex_phone'],
  })
  add('device_tracker.alex_phone', 'home', { friendly_name: 'Alex phone' })
  add('sensor.alex_phone_area', 'not_home', { friendly_name: 'Alex phone area' })
  entities['device_tracker.alex_phone'] = { entity_id: 'device_tracker.alex_phone', device_id: 'alex_phone' }
  entities['sensor.alex_phone_area'] = { entity_id: 'sensor.alex_phone_area', device_id: 'alex_phone' }
  config.rooms = config.rooms?.map(room => {
    add(`binary_sensor.${room.id}_presence`, 'off', { device_class: 'occupancy' })
    return { ...room, presence: { entity: `binary_sensor.${room.id}_presence` } }
  })
  config.screens = { [screenId()]: { name: 'Demo', follow: { who: follow } } }
}

type CardElement = HTMLElement & { setConfig: (c: CardConfig) => void; hass: HomeAssistant }
const element = document.createElement(params.has('editor') ? 'diorama-card-editor' : 'diorama-card') as CardElement
const hass = (): HomeAssistant => ({
  states: structuredClone(states),
  areas: DEMO_AREAS,
  entities,
  user: { id: 'demo-user', name: 'Alex' },
  callService: (_domain, service, data) => {
    const id = data?.entity_id
    if (service === 'set_cover_position' && typeof id === 'string' && states[id]) {
      run(id, Number(data?.position))
      return Promise.resolve()
    }
    if (typeof id === 'string' && states[id]) {
      flip(states[id])
      element.hass = hass()
    }
    return Promise.resolve()
  },
  themes: { darkMode: !light },
})
const runs = new Map<string, ReturnType<typeof setInterval>>()
// Where each cover really is while it runs, apart from what it reports.
const reals = new Map<string, number>()
// Like a cover made from a template, one sent somewhere first reports that
// place as it starts, then where it really is.
function run(id: string, to: number) {
  clearInterval(runs.get(id))
  const entity = states[id]
  let at = reals.get(id) ?? Number(entity.attributes.current_position ?? 0)
  if (at !== to) {
    entity.attributes.current_position = to
    entity.state = to > at ? 'opening' : 'closing'
    element.hass = hass()
  }
  const step = () => {
    const next = at < to ? Math.min(at + 10, to) : Math.max(at - 10, to)
    entity.attributes.current_position = next
    entity.state = next === to ? (next > 0 ? 'open' : 'closed') : next > at ? 'opening' : 'closing'
    at = next
    reals.set(id, at)
    if (next === to) clearInterval(runs.get(id))
    element.hass = hass()
  }
  runs.set(id, setInterval(step, 500))
}
// `drawings` shows the settings' room drawings part, as if half drawn.
if (params.has('drawings')) {
  const { setDrawings } = await import('#/prerender/progress.ts')
  const states = ['drawn', 'drawn', 'drawing', 'waiting', 'failed'] as const
  setDrawings({
    busy: true,
    rooms: (config.rooms ?? []).map((r, i) => ({ id: r.id, name: r.name ?? r.id, state: states[i % states.length] })),
  })
}
element.style.cssText = 'display:block;width:100vw;height:100vh'
element.setConfig(config)
element.hass = hass()
// `layers=<room>` draws the room as the pre-drawn card's pictures and shows
// them, on the house's own background, in place of the card.
const layersOf = params.get('layers')
if (layersOf) {
  // `editoropen` draws as the app's page does, with the editor open.
  if (params.has('editoropen')) (await import('#/lib/editorOpen.ts')).holdEditorOpen()
  const { drawRoom } = await import('#/prerender/draw.tsx')
  const { prepared } = await import('#/main.tsx')
  const drawn = await drawRoom(hass(), prepared(config), layersOf)
  const show = (blob: Blob, label: string) => {
    const figure = document.createElement('figure')
    figure.style.cssText = 'margin:8px;color:#ccc;font:12px system-ui'
    figure.innerHTML = `<figcaption>${label}</figcaption>`
    const img = document.createElement('img')
    img.src = URL.createObjectURL(blob)
    img.style.cssText = 'width:960px;background:#888;image-rendering:pixelated'
    figure.append(img)
    document.body.append(figure)
  }
  if (drawn) {
    drawn.views.forEach((view, i) => show(view.ink, `view ${i}: ink ${view.ink.size} bytes`))
    show(drawn.views[0].mask, `view 0: mask ${drawn.views[0].mask.size} bytes`)
    const pre = document.createElement('pre')
    pre.style.cssText = 'color:#ccc;font:11px monospace;margin:8px'
    pre.textContent = JSON.stringify(drawn.meta, null, 1)
    document.body.append(pre)
  }
} else if (params.get('flat')) {
  // `flat=<room>` draws the room's pictures, then shows them as the
  // pre-drawn room card does, with presses switching the demo's devices.
  const { drawRoom } = await import('#/prerender/draw.tsx')
  const { prepared } = await import('#/main.tsx')
  const { default: FlatRoom } = await import('#/flat/FlatRoom.tsx')
  const { default: styles } = await import('#/flat/flat.css?inline')
  const { createRoot } = await import('react-dom/client')
  const drawn = await drawRoom(hass(), prepared(config), params.get('flat')!)
  if (drawn) {
    const pictures = await Promise.all(
      drawn.views.map(async view => {
        const image = await createImageBitmap(view.mask)
        const read = document.createElement('canvas')
        read.width = image.width
        read.height = image.height
        const ctx = read.getContext('2d')!
        ctx.drawImage(image, 0, 0)
        return { mask: ctx.getImageData(0, 0, image.width, image.height), ink: URL.createObjectURL(view.ink) }
      }),
    )
    // `view=<n>` opens on that view rather than the room's own.
    let view = Number(params.get('view') ?? drawn.meta.start)
    const holder = document.createElement('div')
    holder.style.cssText = `display:block;width:${params.get('width') ?? '1000'}px;margin:20px auto`
    const shadow = holder.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = styles
    const mount = document.createElement('div')
    shadow.append(style, mount)
    document.body.append(holder)
    const root = createRoot(mount)
    const show = () =>
      root.render(
        <FlatRoom
          hass={flatHass()}
          meta={drawn.meta}
          ink={pictures[view].ink}
          mask={pictures[view].mask}
          view={view}
          onTurn={next => {
            view = next
            show()
          }}
          aspect={params.get('aspect') ?? undefined}
          callouts
          host={() => holder}
        />,
      )
    const flatHass = (): HomeAssistant => ({
      ...hass(),
      callService: (_domain, _service, data) => {
        const id = data?.entity_id
        if (typeof id === 'string' && states[id]) flip(states[id])
        setTimeout(show, 300)
        return Promise.resolve()
      },
    })
    show()
  }
} else document.body.appendChild(element)

// Moves the person, and the room's presence with them, to a room or out.
if (follow) {
  const bar = document.createElement('div')
  bar.style.cssText = 'position:fixed;bottom:12px;left:12px;display:flex;gap:6px;z-index:10;font:13px system-ui'
  const moveTo = (room: string | null) => {
    const area = config.rooms?.find(r => r.id === room)
    states['sensor.alex_phone_area'].state = area ? DEMO_AREAS[area.area_id!].name : 'not_home'
    const now = new Date().toISOString()
    for (const r of config.rooms ?? []) {
      const sensor = states[`binary_sensor.${r.id}_presence`]
      const state = r.id === room ? 'on' : 'off'
      if (sensor.state !== state) Object.assign(sensor, { state, last_changed: now, last_updated: now })
    }
    element.hass = hass()
  }
  for (const room of [...(config.rooms ?? []).map(r => r.id), null]) {
    const button = document.createElement('button')
    button.textContent = room ?? 'out'
    button.dataset.room = room ?? 'out'
    button.style.cssText = 'padding:6px 10px;border-radius:8px;border:none;background:#333;color:#eee;cursor:pointer'
    button.onclick = () => moveTo(room)
    bar.appendChild(button)
  }
  document.body.appendChild(bar)
}
