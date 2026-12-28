import { Drawing, Hatches } from '#/scene/hatch.ts'
import { FILL_MARK, fillOf } from '#/scene/fill.ts'
import type { Hatching } from '#/types.ts'
import SunkInWall from '#/scene/SunkInWall.tsx'
import { inWall, sinksWithWall, WallClearance, WallInset } from '#/scene/walls.ts'
import type { Between } from '#/decoration/between.ts'
import { decorationKind, paramValue, colorValue } from '#/decoration/catalog.ts'
import { usePressActions, type PressAction } from '#/scene/decor/press.ts'
import { DragBadge, DragGhost, travelOf, useDrag, type DragAction } from '#/scene/decor/drag.tsx'
import { grabs, type Grab } from '#/scene/drags.ts'
import { standHeight } from '#/decoration/surfaces.ts'
import { elevationOf } from '#/geometry/elevation.ts'
import ApplianceModel from '#/scene/decor/ApplianceModel.tsx'
import CustomModel from '#/scene/decor/CustomModel.tsx'
import HouseholdModel from '#/scene/decor/Household.tsx'
import NurseryModel from '#/scene/decor/Nursery.tsx'
import DecorModel from '#/scene/decor/DecorModel.tsx'
import DeviceModel from '#/scene/decor/DeviceModel.tsx'
import FurnitureModel from '#/scene/decor/FurnitureModel.tsx'
import HearthModel from '#/scene/decor/Hearth.tsx'
import GadgetModel from '#/scene/decor/Gadgets.tsx'
import CountertopModel from '#/scene/decor/Countertop.tsx'
import GardenModel from '#/scene/decor/Garden.tsx'
import LightModel from '#/scene/decor/LightModel.tsx'
import OutdoorModel from '#/scene/decor/Outdoor.tsx'
import PlugModel from '#/scene/decor/Plug.tsx'
import RattanModel from '#/scene/decor/Rattan.tsx'
import TechModel from '#/scene/decor/Tech.tsx'
import { sameState, type ItemState } from '#/scene/decor/state.ts'
import type { DecorationKind } from '#/decoration/catalog.ts'
import { memo, useContext, useLayoutEffect, useMemo, type ReactNode } from 'react'
import type { DecorationConfig, RoomConfig } from '#/types.ts'
import { Color, MathUtils, SRGBColorSpace } from 'three'
import { useEased } from '#/scene/decor/ease.ts'
import { pressedState, usePressed } from '#/scene/decor/pressed.ts'
import { Faded, type Fade } from '#/scene/decor/fade.tsx'

type Props = {
  item: DecorationConfig
  // Every item in the plan, so one standing on another can follow its top.
  all: DecorationConfig[]
  // The room it stands in, for the models that have to know the floor they
  // are on. Absent in the sidebar's preview, where there is no room.
  room?: RoomConfig
  // The rooms it belongs to, for a piece in a wall between two. Absent for
  // a piece that has only its own.
  between?: Between | null
  // How high the floor it stands on is, in meters. A piece in a wall
  // between two rooms stands with the higher one. Taken from `room` when
  // absent.
  floor?: number
  state: ItemState | null
  // How far the standing desks under it have carried it up.
  raise?: number
  onClick?: PressAction
  // A right click, or a long press, asks Home Assistant for the entity's own
  // dialog, where everything a click cannot do lives: brightness, color,
  // position.
  onOpen?: PressAction
  // The click is only for a press that lands on the piece, not near it.
  exact?: boolean
  // A cover that runs along a line, like a blind, follows a finger dragged
  // along it, and this sends it where it was let go.
  onDrag?: DragAction
  // A drag on this piece moves another one, a blind over a window, which the
  // press finds by where it landed.
  passDrag?: Grab
  // Fades the piece away with height, as a flight of stairs to another
  // floor does.
  fade?: Fade
}

type FamilyModel = (props: {
  kind: DecorationKind
  item: DecorationConfig
  state: ItemState | null
  room?: RoomConfig
  all: DecorationConfig[]
}) => ReactNode

const FAMILY_MODELS: Record<string, FamilyModel> = {
  light: LightModel,
  seating: FurnitureModel,
  table: FurnitureModel,
  storage: FurnitureModel,
  bed: FurnitureModel,
  kitchen: ApplianceModel,
  laundry: ApplianceModel,
  bathroom: ApplianceModel,
  media: DeviceModel,
  climate: DeviceModel,
  cover: DeviceModel,
  security: DeviceModel,
  utility: DeviceModel,
  decor: DecorModel,
  outdoor: OutdoorModel,
  // The models imported into the catalog.
  custom: CustomModel,
}

// Kinds drawn by a model other than their family's: the pieces that come
// alive when they are on, a fire, a tree's lights, a feeder, a litter box
// and a boiler, all live together, as do the desk gadgets, the small kitchen
// appliances, the garden buildings and gates, and the printer, the router
// and the wall tablet, and the smart plug.
const KIND_MODELS: Record<string, FamilyModel> = {
  fireplace: HearthModel,
  christmas_tree: HearthModel,
  pet_feeder: HearthModel,
  litter_box: HearthModel,
  water_heater: HearthModel,
  pc_tower: GadgetModel,
  laptop: GadgetModel,
  wireless_charger: GadgetModel,
  projector_ust: GadgetModel,
  printer_3d: TechModel,
  rattan_armchair: RattanModel,
  rattan_sofa: RattanModel,
  rattan_cube: RattanModel,
  egg_chair: RattanModel,
  home_battery: TechModel,
  router: TechModel,
  wall_tablet: TechModel,
  smart_plug: PlugModel,
  toaster: CountertopModel,
  cooking_robot: CountertopModel,
  air_fryer: CountertopModel,
  louvred_pergola: GardenModel,
  sauna: GardenModel,
  driveway_gate: GardenModel,
  crib: NurseryModel,
  bassinet: NurseryModel,
  loft_bed: NurseryModel,
  kids_sofa: NurseryModel,
  rocking_chair: NurseryModel,
  sound_machine: NurseryModel,
  bath_fan: HouseholdModel,
  chest_freezer: HouseholdModel,
  dog_kennel: HouseholdModel,
}

// The models that read the rest of the plan, not just the piece they stand
// on: the vacuum finds its way round everything on the floor, and a counter
// cuts holes for the sinks standing on it.
// A light's tint, which three keeps in linear, as the sRGB a color is chosen in.
function srgbOf(lit: [number, number, number]): [number, number, number] {
  const c = new Color().setRGB(lit[0], lit[1], lit[2]).getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace)
  return [c.r, c.g, c.b]
}

const READS_PLAN = new Set(['vacuum_robot', 'kitchen_counter'])

// Places one decoration item in the scene. Wall and ceiling items are lifted
// to their mounting height here, so every model can be built from its own
// base up around its origin.
function DecorationModel({
  item,
  all,
  room,
  between,
  floor,
  state,
  raise = 0,
  onClick,
  onOpen,
  exact,
  onDrag,
  passDrag,
  fade,
}: Props) {
  const interactive = usePressActions(onClick, onOpen)
  const wallInset = useContext(WallInset)
  // Out of a wall it was snapped into.
  const clear = useContext(WallClearance).get(item.id)
  const rise = useEased(raise, 2)
  // A press shows as the piece switched on for as long as it runs.
  const pressed = usePressed(item.kind, state?.presses)
  if (pressed && state) state = pressedState(item.kind, state)
  const kind = decorationKind(item.kind)
  const travel = useMemo(() => (kind && onDrag ? travelOf(kind, item) : null), [kind, item, onDrag])
  const level = state?.levels.open ?? (state?.on ? 1 : 0)
  const { frame, level: real, dragged, sent, start } = useDrag(travel, level, state?.text, onDrag)
  if (state && real !== level) state = { ...state, level: real, levels: { ...state.levels, open: real } }
  // Kept fresh on every render, so a press on the window under it starts the
  // drag the piece would.
  useLayoutEffect(() => {
    if (!start) return
    grabs.set(item.id, start)
    return () => {
      if (grabs.get(item.id) === start) grabs.delete(item.id)
    }
  })
  const grab: Grab | undefined = start ?? passDrag
  // Its colors hatched by hand in a line drawing, by the color each slot is
  // painted, which is what its parts are drawn with.
  const hatches = useMemo(() => {
    if (!item.hatching || !kind) return null
    const out = new Map<string, Hatching>()
    for (const [slot, hatching] of Object.entries(item.hatching))
      out.set(colorValue(kind, item.colors, slot, item.variant).toLowerCase(), hatching)
    return out
  }, [kind, item.hatching, item.colors, item.variant])
  // What it is filled with in a line drawing while it is on.
  const drawing = useContext(Drawing)
  const lit = state?.glow
  const fillHex =
    drawing && kind
      ? fillOf(
          item.drawing_fill,
          kind.expresses.includes('color') || state?.light === true,
          state?.on ?? false,
          lit && srgbOf(lit),
        )
      : null
  const fill = useMemo(() => (fillHex ? new Color(fillHex) : undefined), [fillHex])
  if (!kind) return null
  const Model = KIND_MODELS[kind.id] ?? FAMILY_MODELS[kind.family]
  if (!Model) return null

  const rotation = MathUtils.degToRad(item.rotation ?? 0)
  // A piece stands on its room's floor, however far that is raised or sunk.
  const lift = (floor ?? elevationOf(room)) + standHeight(item, all) + rise
  // A piece told to hang on the other side of its wall is turned round where
  // it meets the wall. The piece itself keeps facing its room, so it is still
  // in that room and its clicks still go where they did.
  const outside = paramValue(kind, item.params, 'outside', item.variant) > 0.5
  // With walls, a piece hung on one stands out from the room's edge by the
  // wall, the way it faces. Doors and windows sit in the wall itself, and a
  // piece on the other side of its wall is already off it.
  const off = kind.mount === 'wall' && !outside && !inWall(kind.like ?? kind.id) ? wallInset : 0

  // A door or window, and what hangs over it, is as tall as its wall lets it be.
  const inItsWall = (model: ReactNode) =>
    sinksWithWall(kind.like ?? kind.id) ? (
      <SunkInWall
        room={room}
        at={item.position}
        turn={rotation}
        base={standHeight(item, all)}
        height={paramValue(kind, item.params, 'height', item.variant)}
        hung={kind.mount === 'wall' && !inWall(kind.like ?? kind.id)}
      >
        {model}
      </SunkInWall>
    ) : (
      model
    )

  return (
    <group
      // Named so the editor's outline can find the piece that is picked.
      name={`decoration:${item.id}`}
      position={[
        item.position[0] + Math.sin(rotation) * off + (clear?.[0] ?? 0),
        lift,
        -item.position[1] + Math.cos(rotation) * off - (clear?.[1] ?? 0),
      ]}
      rotation={[0, rotation, 0]}
      // A press that lands near this item rather than on it finds these. A
      // piece with nothing to do says which room it stands in instead, so a
      // press on it counts as one on that room's floor. Both say the room,
      // which is how the rest of the home is told from a focused room, and a
      // piece in a wall between two rooms says both.
      userData={{
        ...(onClick && { pick: { click: onClick, open: onOpen ?? onClick, exact } }),
        ...(grab && { drag: grab }),
        room: item.room,
        // The floor it stands on, which is where a piece's height counts from
        // when a high piece may turn see-through.
        floor: floor ?? elevationOf(room),
        ...(between && { rooms: between.rooms, between }),
        // Its fill in a line drawing, for the drawing's fill picture, see hatch.ts.
        [FILL_MARK]: fill,
      }}
      {...interactive}
      onPointerDown={e => {
        interactive.onPointerDown?.(e)
        grab?.(e.nativeEvent, e.point)
      }}
    >
      <group ref={frame} rotation={[0, outside ? Math.PI : 0, 0]}>
        <Hatches.Provider value={hatches}>
          <Faded fade={fade}>{inItsWall(<Model kind={kind} item={item} state={state} room={room} all={all} />)}</Faded>
        </Hatches.Provider>
        {travel && state && (
          // The ghost is where the finger takes it, with no easing.
          <DragGhost level={dragged ?? sent}>
            {open =>
              inItsWall(
                <Model
                  kind={kind}
                  item={item}
                  state={{ ...state, on: open > 0, level: open, levels: { ...state.levels, open }, dragged: true }}
                  room={room}
                  all={all}
                />,
              )
            }
          </DragGhost>
        )}
        {travel && <DragBadge travel={travel} dragged={dragged} />}
      </group>
    </group>
  )
}

// A piece is only drawn again when something it shows has changed. Moving a
// slider on one piece, or a device reporting on another, used to rebuild
// every model in the flat, and the plan a piece stands in changes with every
// edit, so it only counts through the height it lifts the piece to.
function unchanged(a: Props, b: Props) {
  if (a.raise !== b.raise || a.floor !== b.floor) return false
  if (a.fade?.from !== b.fade?.from || a.fade?.to !== b.fade?.to) return false
  if (JSON.stringify(a.between ?? null) !== JSON.stringify(b.between ?? null)) return false
  if (a.item !== b.item || a.room !== b.room || a.onClick !== b.onClick || a.onOpen !== b.onOpen || a.exact !== b.exact)
    return false
  if (a.onDrag !== b.onDrag || a.passDrag !== b.passDrag) return false
  if (!sameState(a.state, b.state)) return false
  if (a.all === b.all) return true
  return !READS_PLAN.has(a.item.kind) && standHeight(a.item, a.all) === standHeight(b.item, b.all)
}

export default memo(DecorationModel, unchanged)
