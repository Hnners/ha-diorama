export type EntityState = {
  entity_id: string
  state: string
  attributes: Record<string, unknown>
  last_changed: string
  last_updated: string
}

export type Area = {
  area_id: string
  name: string
  floor_id: string | null
  icon: string | null
}

export type EntityRegistryEntry = {
  entity_id: string
  device_id?: string | null
  area_id?: string | null
  name?: string | null
  hidden?: boolean
  entity_category?: string | null
  // The integration it comes from, like androidtv_remote.
  platform?: string
}

export type DeviceRegistryEntry = {
  id: string
  area_id?: string | null
  name?: string | null
  name_by_user?: string | null
}

// Minimal subset of the hass object HA passes to cards.
export type HomeAssistant = {
  states: Record<string, EntityState>
  areas: Record<string, Area>
  entities?: Record<string, EntityRegistryEntry>
  devices?: Record<string, DeviceRegistryEntry>
  callService: (
    domain: string,
    service: string,
    data?: Record<string, unknown>,
    target?: Record<string, unknown>,
    notifyOnError?: boolean,
  ) => Promise<unknown>
  themes: { darkMode: boolean }
  // Who is logged in on this screen. A person entity names theirs as its
  // `user_id`.
  user?: { id: string; name?: string }
  locale?: { language: string }
  language?: string
  // The state and attributes as Home Assistant words them, translated and
  // with their units. Missing on very old versions.
  formatEntityState?: (entity: EntityState, state?: string) => string
  formatEntityAttributeValue?: (entity: EntityState, attribute: string, value?: unknown) => string
  // A message on the websocket that gets one answer, like a stretch of history.
  callWS?: <T>(message: Record<string, unknown>) => Promise<T>
  // A call to the REST API, like the events of a calendar.
  callApi?: <T>(method: 'GET' | 'POST', path: string, data?: Record<string, unknown>) => Promise<T>
  // The websocket, for what is only sent to those who ask, like a forecast.
  connection?: {
    subscribeMessage: <T>(callback: (message: T) => void, message: Record<string, unknown>) => Promise<() => void>
  }
  // Inside the companion app, the way to send it messages.
  auth?: { external?: { fireMessage: (message: { type: string }) => void } }
}

// Plan coordinates in meters. x grows to the right, y grows upward on the plan.
export type Point = [number, number]

// Where the camera stands and what it looks at, in scene meters: x as on
// the plan, y up, z the plan's y with its sign flipped. Saved from the
// editor's 3D view, never written by hand.
export type CameraView = {
  position: [number, number, number]
  target: [number, number, number]
}

// A floor of the home, one storey. A card with more than one shows one
// floor at a time. `level` orders them, 0 the ground floor, 1 the one above
// it and -1 a basement, as Home Assistant numbers its own floors.
export type FloorConfig = {
  id: string
  name?: string
  level?: number
  // The view the card opens this floor with. Without one it takes the
  // card's own, framed on this floor's rooms.
  camera?: CameraView
}

export type RoomConfig = {
  id: string
  name?: string
  area_id?: string
  // The floor of the home it is on, by id. A room that names none, or one
  // the card does not have, is on the floor the card opens on.
  floor_id?: string
  points: Point[]
  radius?: number
  color?: string
  // How far the floor stands above the rest of the home, or below it when
  // negative, in meters: a raised platform, a step or a sunken living room.
  // Everything in the room stands on it.
  elevation?: number
  // Set by the card, never saved: with every floor in view at once, how far
  // the whole floor this room is on is lifted above the lowest one.
  storey?: number
  // A sensor that says someone is in the room. While it does, the floor is
  // seen through a filter of `color`, black by default, laid over it at
  // `strength`, from 0 to 1.
  presence?: { entity: string; color?: string; strength?: number }
  // Floor material from the theme's list, with an optional color tint.
  floor?: { material: string; color?: string; scale?: number; rotation?: number; intensity?: number }
  // Where the camera goes when the room is clicked in the card. A room
  // without one is framed alone, from the side the card opens on.
  camera?: CameraView
  // The hatching of its floor and its walls in a line drawing, where it is
  // set by hand. Left out, each is hatched by how dark it is.
  hatching?: { floor?: Hatching; walls?: Hatching }
  // Entities with no piece on the plan that still get a tile in this room's
  // part of the side panel, such as a scene, a sensor or a thermostat.
  entities?: string[]
  // The order of the room's tiles in the side panel, as entity ids, both
  // the devices on the plan and the entities above. An entity with several
  // widgets is named once for each.
  order?: string[]
  // Devices on the plan whose tile the side panel leaves out, as entity ids.
  hidden?: string[]
  // The card each entity's tile is, by entity id, in place of the one the
  // side panel picks for its domain.
  tiles?: TileChoices
  // Rooms open beside this one whose sign on the floor is left out of this
  // room's view, as room ids.
  hide_arrows?: string[]
  // A garden, a patio or a drive: no walls of its own when the card has
  // walls, and the building's walls along it are its outside walls.
  outdoor?: boolean
  // The color of this room's walls inside, when the card has walls.
  wall_color?: string
  // A color for each of its walls inside, by the edge it stands on: the
  // edge from the first point to the second, and so on round. A wall with
  // none takes the room's color.
  wall_colors?: (string | null)[]
  // The outside of this room's walls, in place of the home's: brick, plain
  // or timber panelling, as for a garden shed, and the color it is tinted.
  outside_walls?: 'brick' | 'plain' | 'wood'
  outside_color?: string
  // A timber fence round an outside space: its height in meters on each
  // edge it stands on, by edge as for `wall_colors`, nothing for none. It
  // gives way to the home's walls where a room runs along the edge.
  // `slat` is how tall each board is, and `color` the stain.
  fence?: { heights: (number | null)[]; slat?: number; color?: string }
}

// The side panel's section for the whole home.
export type HomeConfig = {
  name?: string
  // The home's entities, in the order their tiles show, an entity with
  // several widgets named once for each.
  entities?: string[]
  tiles?: TileChoices
  // Keeps every room's tiles under the home's own with the whole home in
  // view, instead of the home's alone. A room in view still shows only its
  // own.
  show_rooms?: boolean
}

// A card of the side panel chosen for an entity: its type and its options,
// with the entity left out since it is the key. A list gives the entity a
// widget for each card in it.
export type TileChoice = { type: string; [key: string]: unknown }
export type TileChoices = Record<string, TileChoice | TileChoice[]>

// The background laid behind the view the card is in, for a light and for
// a dark dashboard: one of the card's own by its id, or `theme` to leave
// the dashboard's. Graphite when not set. With `show` false the card lays
// none at all and the dashboard keeps its own, whatever the two say.
export type BackgroundConfig = {
  show?: boolean
  light?: string
  dark?: string
}

// A Home Assistant entity placed in a room.
// An entity a decoration item stands in for. A device is never placed on
// its own: the room and position follow the item that stands behind it.
export type DeviceConfig = {
  entity_id: string
  room: string
  position: Point
  // Which of the device's percentages feeds each percentage of the items it
  // stands behind, for example its tilt driving a blind's slats.
  levels?: Record<string, string>
  // Decoration items that stand in for this device in 3D.
  decorations?: string[]
}

// How a color of a piece is hatched in a line drawing, set by hand: how many
// directions of line, 0 for none, 1 upright, 2 upright and a diagonal, 3 a
// crosshatch, 4 a crosshatch with upright lines too, and how far apart the
// lines are, in screen pixels.
export type Hatching = { lines: number; spacing: number }

// How a piece with no device stands: on or off, its levels by its own ids
// (open, tilt), 0 to 1, a light's tint, and a reading for a piece that shows
// one, such as a battery's charge in percent.
export type RestState = {
  on: boolean
  levels: Record<string, number>
  tint?: { mode: 'white'; kelvin: number } | { mode: 'color'; hex: string }
  value?: number
}

// A decoration item placed in a room: furniture, lamps, plants and the like.
export type DecorationConfig = {
  id: string
  // One of the kinds in the decoration catalog.
  kind: string
  room: string
  position: Point
  // Degrees, counter clockwise on the plan.
  rotation?: number
  // Id of the item this one stands on, for example the table under a lamp.
  // Its height follows that item's top, and it moves when that item moves.
  on?: string
  // Shows its device's state and does not act on it: a click opens the
  // device's dialog in Home Assistant instead of switching it.
  show_only?: boolean
  // Reads its cover the other way round: shut where the device says open
  // or on, and open where it says closed or off. Only on a piece that opens
  // and shuts with a cover.
  invert?: boolean
  // Stands on the floor, where it would stand at the height of its own
  // otherwise. Only read while it stands on nothing.
  floor?: boolean
  // Never turns see-through when it stands between the camera and a
  // device, as a door or a tall piece otherwise does.
  solid?: boolean
  // Kind specific numbers, for example size or cord length, in meters.
  params?: Record<string, number>
  // Colors per material slot, as hex strings.
  colors?: Record<string, string>
  // A light's color when on, as a hex string, for when its device says
  // none: a switch, or a light that has no color of its own. The warm
  // default glow when absent. A device that gives a color or a white
  // still shows its own.
  light_color?: string
  // A light's brightness when on, from 0 to 1, for a device that has no
  // brightness of its own, such as a switch. Full when absent.
  light_brightness?: number
  // Which of the kind's styles it is drawn in. The kind's first when absent.
  variant?: string
  // An entity that decides whether the piece is there at all, like an
  // input_boolean for a Christmas tree. It shows while the entity is in
  // `state`, 'on' when absent, and is left out otherwise, with everything
  // standing on it. The editor always shows it, so it can still be moved.
  show_when?: { entity: string; state?: string }
  // How the piece stands while no device is behind it, as set in the editor:
  // a door left open, a lamp left on in a color, blinds half down, a
  // battery's charge. Once a device is chosen, the device decides instead.
  rest?: RestState
  // The hatching of its colors in a line drawing, by the color's slot, where
  // it is set by hand. A color left out is hatched by how dark it is.
  hatching?: Record<string, Hatching>
  // What the piece is filled with in a line drawing while it is on, behind
  // its hatching: a color, 'light' for the color a light is lit in, or
  // 'none'. Missing is 'light' for a light and 'none' for anything else.
  drawing_fill?: string
  // A picture on a piece of wall art: a small WebP or JPEG, 512 pixels on its
  // longest side at most, as a data URL, kept with the piece.
  image?: string
  // Set by the card, never saved: a flight of stairs seen from the floor it
  // leads up to is drawn this far below that floor, so its top meets it.
  below?: number
}

// A 3D model imported into the editor's catalog, by id. Pieces placed from
// it name it in their kind as `model:<id>`, so it is kept once however many
// times it is placed.
export type ModelConfig = {
  // What the catalog calls it, the file's name to start with.
  name: string
  // Its own size in meters, as width, depth and height, after the unit it
  // was made in is guessed. Its sliders start here.
  size: [number, number, number]
  // Where it goes: on the floor, the default, on a wall or from the ceiling.
  mount?: 'floor' | 'wall' | 'ceiling'
  // How many triangles it has, all its parts together.
  triangles: number
  // Its parts, each one a color the item panel can set. A part's shape is
  // kept here, `vertices` as three 16 bit numbers per corner across the
  // model's own box and `triangles` as indexes into them, both base64.
  parts: { name: string; vertices?: string; triangles?: string }[]
  // A file to read the shape from instead, like one in /config/www, which
  // Home Assistant serves as /local/. The parts then only name the colors.
  url?: string
  // The parts that light up, by name, like the shade of a lamp. A model
  // with any of them can stand for a light, and glows with it.
  glow?: string[]
  // The shape as it was imported, kept after it is simplified until the
  // simpler one is confirmed, so it can be had back. The S.I.M.S. app keeps
  // its parts in a file of their own, named by `stored`, so the house does
  // not carry them every time it is opened.
  original?: {
    parts?: { name: string; vertices?: string; triangles?: string }[]
    triangles: number
    stored?: string
  }
  // What color each glowing part lights up in, by part name: 'body' for the
  // part's own color, or a color of its own. A part not named takes the
  // light's color, as the light is set in Home Assistant.
  glow_colors?: Record<string, string>
  // The color each part starts in, by part name, for every piece placed
  // from it. A piece's own colors still change it.
  colors?: Record<string, string>
  // The built-in piece the model works as, by its kind id, like
  // fan_ceiling or tv_wall: it then takes that piece's devices, icon,
  // widget and controls, and keeps its own shape.
  acts_as?: string
}

export type WallsConfig = {
  // How high they stand above each floor, in meters.
  height?: number
  // How thick each room's walls are, on its own side of its edges. Two rooms
  // side by side make a wall of twice this between them.
  thickness?: number
  // The walls' color inside the rooms, for a room without its own.
  color?: string
  // The outside of the home: brick, the default, plain in its color, or
  // timber panelling.
  outside?: 'brick' | 'plain' | 'wood'
  outside_color?: string
  // The outside walls at the back of the home, away from the camera, stand
  // to full height, and the rest stay at `height`. Where a tall wall meets a
  // low one it runs on into it by `jut` and steps down to it with a curve of
  // `radius`. Left out, every wall is low.
  tall?: { height?: number; jut?: number; radius?: number }
}

export type CardConfig = {
  type: string
  // Colors saved as favourites, offered by every color well in the editor.
  palette?: string[]
  // The floors of the home, for a home of more than one. Without them, or
  // with one, every room is on the same floor.
  floors?: FloorConfig[]
  rooms?: RoomConfig[]
  devices?: DeviceConfig[]
  decorations?: DecorationConfig[]
  // Doors and high pieces with no device go see-through while they stand
  // between the camera and a piece with one. On unless set to false.
  ghost_in_way?: boolean
  // Models imported into the editor's catalog, by id.
  models?: Record<string, ModelConfig>
  // Corner radius in meters applied to rooms without their own.
  radius?: number
  // Gap in meters between adjacent rooms.
  gap?: number
  // Cut away walls along every room's edges, with gaps for its doors and
  // windows. Left out, the rooms are open floors.
  walls?: WallsConfig
  // Card aspect ratio as "width:height". 16:9 without one. fill takes the
  // whole of whatever holds the card, which then sets its shape.
  aspect_ratio?: string
  // The aspect ratio while the card is narrower than 600 px, as on a phone.
  // Without it the card keeps `aspect_ratio` at every width, or is square
  // when that is not set either.
  aspect_ratio_mobile?: string
  // Where the sun comes from, in degrees clockwise from the top of the plan.
  // 0 puts it beyond the top edge, 90 to the right of it.
  sun_direction?: number
  // How bright the soft fill is that lights every room before any lamp
  // does, as a multiple of the usual. 1 when absent. Lamps and the sun are
  // left as they are, so a room with a lamp on still stands out.
  fill_light?: number
  // How bright the whole picture is, lamps, sun and all, as a multiple of the
  // usual. 1 when absent.
  brightness?: number
  // How strong the lamps are, as a multiple of the usual. 1 when absent.
  lamp_light?: number
  // Whether shadows have a clear edge, the default, or a soft one.
  shadows?: 'crisp' | 'soft'
  // The view the card opens with. Without one the camera frames the plan.
  camera?: CameraView
  // Set by the room card, never saved: the one room it shows, alone, from
  // one of the eight compass views, with a camera that stays put.
  fixed_room?: string
  // How every room card looks at its room: down at this many degrees from
  // level, and this many times closer than the room fitted to the card.
  room_views?: { pitch?: number; zoom?: number }
  // With a fixed room: a label for each device in it, joined to the device
  // by a line, saying what it is and how it stands. On unless false.
  callouts?: boolean
  // Set by a room card in the drawing style: the view as a line drawing,
  // dark lines on paper white.
  drawing?: boolean
  // The rooms the view of the whole home frames, as room ids, as if they
  // were the only ones. The others still show where they fall in it and
  // still take clicks. Every room when empty or not set.
  frame_rooms?: string[]
  // What a click on a device goes to first. `device`, the default, acts on
  // the device wherever it is clicked from. `room` takes the click for the
  // room the device stands in while that room is not the one the camera has
  // flown to, so a device only answers from inside its room.
  first_click?: 'device' | 'room'
  // Puts the diorama on two thirds of the width and a panel of tiles on
  // the rest: a heading per room, then a tile for each of its devices and
  // of its `entities`. On a narrow card the panel goes under the diorama.
  side_panel?: boolean
  // Hides the Diorama tiles elsewhere on the dashboard that belong to
  // another area while a room is in view. Off, they all stay. The side
  // panel follows the room either way.
  filter_tiles?: boolean
  // With false, a home of several floors shows no floor switch in its
  // corner, and its floors are only reached by the stairs between them.
  floor_switch?: boolean
  // With true, the floor switch of a home of several floors has one more
  // button above the floors, which shows them all at once, stacked.
  all_floors?: boolean
  // The side panel's own section for the whole home, under its `name`,
  // Home by default: the tiles of its `entities`, in this order. With any
  // set, it is all the panel shows with the whole home in view, unless
  // `show_rooms` is on, and each room's tiles show only while that room is
  // in view.
  home?: HomeConfig
  // The order of the rooms in the side panel, by id. A room it does not name
  // follows the ones it does, in the plan's order.
  room_order?: string[]
  background?: BackgroundConfig
  // Sizes of the side panel's layout for each screen it is seen on, by the
  // id the screen gave itself. Set from the card's settings on that screen.
  screens?: Record<string, ScreenConfig>
}

// One screen's sizes. Without them the diorama takes two thirds of the
// width beside the tiles and the shape of `aspect_ratio_mobile` over them.
export type ScreenConfig = {
  // Only there to tell the screens apart.
  name?: string
  // The part of the width the diorama takes with the tiles beside it, in
  // percent.
  width?: number
  // The part of the height the diorama takes with the tiles under it, in
  // percent, in a panel view.
  height?: number
  // Flies to the room someone is in, on this screen only. Off when absent.
  follow?: FollowConfig
}

// Who the card follows from room to room. `who` is `me`, the person of the
// user logged in, a person's entity id, or `anyone`, the room whose
// presence sensor last saw someone come in. `sensor` names the sensor that
// says which area the person is in, when it is not found among the
// entities of their trackers.
export type FollowConfig = {
  who: string
  sensor?: string
}

// A card Home Assistant's card picker offers for an entity.
type Suggestion = { label?: string; config: Record<string, unknown> }

declare global {
  interface Window {
    customCards?: {
      type: string
      name: string
      description?: string
      // Draws the card from its stub config in Home Assistant's card picker.
      preview?: boolean
      // The cards Home Assistant offers for an entity picked by entity.
      getEntitySuggestion?: (hass: HomeAssistant, entityId: string) => Suggestion | Suggestion[] | null
    }[]
  }
}
