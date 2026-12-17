import ViewArrows from '#/ViewArrows.tsx'
import { DEFAULT_ZOOM, nearestView, viewDirection } from '#/lib/roomViews.ts'
import type { RootState } from '@react-three/fiber'
import Callouts from '#/Callouts.tsx'
import type { Anchors } from '#/scene/anchors.tsx'
import { entityName } from '#/devices/catalog.ts'
import { DEFAULT_ASPECT_RATIO_MOBILE } from '#/constants.ts'
import { aspectRatioCss } from '#/lib/aspect.ts'
import { useBackToHome } from '#/lib/backButton.ts'
import { useDevSettings } from '#/lib/devSettings.ts'
import { cn } from '#/lib/utils.ts'
import { EDGE_FADE_MASK } from '#/theme.ts'
import arrowLeft from '@phosphor-icons/core/assets/bold/arrow-left-bold.svg?raw'
import { useEditorOpen } from '#/lib/editorOpen.ts'
import { useEmptyClick } from '#/lib/emptyClick.ts'
import { FOLLOW_ANYONE, followedRoom, useFollow, useLastDetected } from '#/lib/follow.ts'
import FloorSwitch from '#/components/FloorSwitch.tsx'
import {
  ALL_FLOORS,
  floorFilter,
  floorOf,
  floorsOf,
  floorView,
  stackedView,
  stairLinks,
  startFloor,
} from '#/lib/floors.ts'
import { cardKey, keepFloor, keepRoom, lastFloor, lastRoom } from '#/lib/lastRoom.ts'
import { usePreviewRoom } from '#/lib/previewRoom.ts'
import { useRoomFilter } from '#/lib/roomFilter.ts'
import { thisScreen } from '#/lib/screen.ts'
import { FpsBadge, type FpsTicks } from '#/scene/FpsMeter.tsx'
import Scene, { type CameraHandle } from '#/scene/Scene.tsx'
import type { CameraView, CardConfig, HomeAssistant } from '#/types.ts'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'

type Props = {
  hass: HomeAssistant | null
  config: CardConfig
  // In a panel view the card has the screen to itself and nothing to
  // scroll, so the wheel and a finger dragged up or down move the view.
  panel?: boolean
  // The copy of the card in Home Assistant's edit dialog, which follows the
  // room the card's settings are working on.
  preview?: boolean
  // Handed a picture of the view once it has finished coming in, for a
  // room card to show the next time while it builds the view again.
  onSnapshot?: (picture: Blob) => void
  // Told once the view has finished coming in, picture or not.
  onReady?: () => void
  // Handed the view to take apart for a pre-drawn card, see layers.ts.
  take?: (three: RootState) => void
  // For a room card being drawn: which of its eight views to show, and a
  // number that changes to have it taken again.
  turn?: number
  shot?: number
}

// Whether the camera stands in a view, give or take the rounding a view is
// read with. Standing means no one has orbited away since it landed there.
const VIEW_TOLERANCE_M = 0.02
const sameView = (a: CameraView, b: CameraView) =>
  a.position.every((v, i) => Math.abs(v - b.position[i]) <= VIEW_TOLERANCE_M) &&
  a.target.every((v, i) => Math.abs(v - b.target[i]) <= VIEW_TOLERANCE_M)

// How long the picture takes to fade out before another floor comes in,
// and to fade in again after, in milliseconds.
const FLOOR_FADE_MS = 180

export default function Card({
  hass,
  config,
  panel = false,
  preview = false,
  onSnapshot,
  onReady,
  take,
  turn,
  shot,
}: Props) {
  const hasRooms = (config.rooms?.length ?? 0) > 0
  // Hidden under the fullscreen editor, so it holds its last frame. One
  // being taken apart for a pre-drawn card is drawn while the editor is
  // open, which is when the house changes.
  const editorOpen = useEditorOpen()
  const paused = editorOpen && !take
  const camera = useRef<CameraHandle | null>(null)
  // Whether the camera has left the view the card opened with. While it
  // has, a click on nothing takes it back.
  const [away, setAway] = useState(false)
  const { fps } = useDevSettings()
  const [fpsTicks] = useState<FpsTicks>(() => [])
  // A click on a room's floor takes the camera to the view saved for it. A
  // second click on that floor takes it back to the opening one, however
  // the camera has been turned, panned or zoomed since. The saved view is
  // fitted to the card the way the opening one is, backed off along its
  // angle until the whole room shows. A room with no view saved has the one
  // the camera works out for it, the room alone filling the picture.
  //
  // The room flown to stands alone: the rest of the home fades away and
  // takes no presses until the camera heads back.
  //
  // A card built again, as when the app comes back from the background,
  // opens on the room it was showing. The edit dialog's copy follows the
  // settings instead.
  // A room card shows one room, always, from that room's view, and the
  // camera stays there: the room and its devices, and nothing to fly to.
  const fixed = config.fixed_room && config.rooms?.some(r => r.id === config.fixed_room) ? config.fixed_room : null
  const card = preview || fixed ? null : cardKey(config)
  const [focus, setFocus] = useState<string | null>(() => fixed ?? (card ? lastRoom(card) : null))
  // A room card looks at its room from one of eight sides, starting with
  // the one nearest the view saved for it, and turns with its arrows.
  const fixedRoom = fixed ? config.rooms?.find(r => r.id === fixed) : undefined
  const [ownTurn, setTurn] = useState(() => nearestView(fixedRoom?.camera))
  const view = turn ?? ownTurn
  const pitch = config.room_views?.pitch
  const zoom = config.room_views?.zoom ?? DEFAULT_ZOOM
  const around = useMemo(
    () => (fixed ? { from: viewDirection(view, pitch), zoom } : undefined),
    [fixed, view, pitch, zoom],
  )
  // A home of more than one floor shows one at a time, the ground floor to
  // start with, or the floor of the room it was showing. Everything below
  // works on the floor in view as if it were the whole home.
  const floors = useMemo(() => floorsOf(config), [config])
  const [floorAsked, setFloor] = useState<string | null>(() => {
    const room = focus && config.rooms?.find(r => r.id === focus)
    if (room) return floorOf(room, floors) ?? null
    return card ? lastFloor(card) : null
  })
  // A card that offers it can show every floor at once, stacked.
  const stacked = floors.length > 1 && config.all_floors === true && floorAsked === ALL_FLOORS
  const floor =
    floors.length > 1
      ? stacked
        ? ALL_FLOORS
        : (floors.find(f => f.id === floorAsked)?.id ?? startFloor(floors)?.id ?? null)
      : null
  const shown = useMemo(() => (stacked ? stackedView(config) : floorView(config, floor)), [config, floor, stacked])
  // The flights of stairs that lead off this floor, up or down.
  const links = useMemo(
    () => stairLinks(config).filter(link => link.lower.floor === floor || link.upper.floor === floor),
    [config, floor],
  )
  const stairs = useMemo(() => new Set(links.map(link => link.id)), [links])
  const roomOf = (id: string) => shown.rooms?.find(r => r.id === id)
  const viewOf = (id: string) => {
    const room = roomOf(id)
    return room && camera.current?.show(room)
  }
  // A room that has left the plan holds no focus. A room card's room always
  // has it.
  const focused = fixed ?? (focus !== null && roomOf(focus) ? focus : null)
  // The side panel follows the room in view, and the Diorama tiles on the
  // dashboard too when the card says so.
  // The tiles are told the floor too, so what is on the others steps aside.
  const onFloor = useMemo(() => (floor && !stacked ? floorFilter(config, floor) : undefined), [config, floor, stacked])
  useRoomFilter(focused ? roomOf(focused) : undefined, config.filter_tiles === true, onFloor)
  useEffect(() => {
    if (card) keepRoom(card, focused)
  }, [card, focused])
  useEffect(() => {
    if (card && floor) keepFloor(card, floor)
  }, [card, floor])
  // Another floor comes in with the picture faded out, so the home does not
  // jump from one floor to the next under the viewer's eyes. The camera
  // lands on it straight away: on its whole floor, or on the room asked for.
  const [fading, setFading] = useState(false)
  const fadeTimer = useRef(0)
  useEffect(() => () => window.clearTimeout(fadeTimer.current), [])
  const goFloor = (to: string, room: string | null = null, fade = true) => {
    window.clearTimeout(fadeTimer.current)
    const land = () => {
      setFloor(to)
      setFocus(room)
      // Back in once the floor has had a frame or two to draw.
      requestAnimationFrame(() => requestAnimationFrame(() => setFading(false)))
    }
    if (!fade) return land()
    setFading(true)
    fadeTimer.current = window.setTimeout(land, FLOOR_FADE_MS)
  }
  const goHome = () => {
    setFocus(null)
    camera.current?.reset()
  }
  // On a screen set to follow someone, the camera flies to the room they
  // walk into, unless the card was touched in the last while. Never in the
  // edit dialog, nor under the fullscreen editor.
  const follow = preview || fixed ? undefined : thisScreen(config)?.follow
  const lastDetected = useLastDetected(hass, config, follow?.who === FOLLOW_ANYONE)
  const target = follow?.who === FOLLOW_ANYONE ? lastDetected : followedRoom(hass, config, follow)
  const touched = useFollow(target, !!follow && !paused, id => {
    if (id === focused) return true
    // A room on another floor takes the card to that floor, faded over.
    const room = config.rooms?.find(r => r.id === id)
    const there = room && floors.length > 1 ? floorOf(room, floors) : floor
    if (room && there && there !== floor) {
      goFloor(there, id)
      return true
    }
    const view = viewOf(id)
    if (!view || !camera.current) return false
    setFocus(id)
    camera.current.flyTo(view)
    return true
  })
  // The back button, a phone's own too, takes a room in view back to the
  // whole home. Not in the edit dialog, whose back closes it.
  useBackToHome(
    focused !== null && !fixed,
    () => {
      touched()
      goHome()
    },
    !preview,
  )
  // So does a click on empty space anywhere on the dashboard, like the side
  // panel around its tiles or the gaps between cards.
  useEmptyClick(focused !== null && !preview && !fixed, () => {
    touched()
    goHome()
  })
  const showRoom = (asked: string, through?: string[]) => {
    // A press on a door or a window in the wall of the focused room goes
    // through it, to the room on its other side, when that one has a view.
    const beyond = focused && through?.includes(focused) ? through.find(id => id !== focused && roomOf(id)) : undefined
    // Around a focused room only that room can be pressed, and the pieces in
    // its walls that were put in the room on the other side. A press on one
    // of those with nowhere to go is a press on the room that is showing.
    const id = beyond ?? focused ?? asked
    // With every floor in view, a room takes the card to its own floor,
    // with that room in view.
    const room = stacked ? config.rooms?.find(r => r.id === id) : undefined
    const there = room && floorOf(room, floors)
    if (there) return goFloor(there, id)
    const view = viewOf(id)
    if (!view || !camera.current) return
    if (id === focused || sameView(camera.current.view(), view)) goHome()
    else {
      setFocus(id)
      camera.current.flyTo(view)
    }
  }
  // In the edit dialog the camera goes to the room whose tiles are being
  // worked on, and back to the whole home when the home's are. The 3D view
  // may still be loading, so it is tried again on the next frames until the
  // camera is there.
  const asked = usePreviewRoom()
  const previewing = preview ? asked : null
  const followed = useRef<string | null>(null)
  useEffect(() => {
    // The card opens on the whole home already, with nothing to undo.
    if (!preview || previewing === followed.current) return
    followed.current = previewing
    let frame = 0
    let tries = 0
    const go = () => {
      if (!camera.current) {
        if (++tries < 120) frame = requestAnimationFrame(go)
        return
      }
      // A room on another floor takes the card to that floor first.
      const asked = previewing ? config.rooms?.find(r => r.id === previewing) : undefined
      const there = asked && floors.length > 1 ? floorOf(asked, floors) : floor
      if (asked && there && there !== floor) return goFloor(there, asked.id, false)
      const view = previewing ? viewOf(previewing) : undefined
      if (view) {
        setFocus(previewing)
        camera.current.flyTo(view)
      } else goHome()
    }
    go()
    return () => cancelAnimationFrame(frame)
    // Only a change of the room asked for moves the camera.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, previewing])
  // A click on nothing at all, the air around the home or where the faded
  // rooms were, takes the camera back to the opening view.
  const showHome = () => {
    if (away || focused) goHome()
  }
  // A click on a flight of stairs that leads to another floor goes there,
  // to the room at the other end, the way a door leads into the next room.
  const climb = (id: string) => {
    const link = links.find(l => l.id === id)
    if (!link) return
    const end = link.lower.floor === floor ? link.upper : link.lower
    goFloor(end.floor, end.room)
  }
  // The floor switch takes the camera to the whole of the floor picked, and
  // the floor already in view back to its whole floor.
  const pickFloor = (id: string) => {
    if (id === floor) showHome()
    else goFloor(id)
  }
  // With rooms first, a click on a device in a room the camera has not flown
  // to goes to that room. The card comes with devices first, where a device
  // answers from anywhere.
  const roomFirst = (id: string, ask = false) => {
    // With a room focused, whatever can be pressed is in it or in its walls.
    if (config.first_click !== 'room' || focused || !roomOf(id) || !camera.current) return false
    if (ask) return true
    showRoom(id)
    return true
  }

  // A room card's devices, each with a label joined to it: every device in
  // the room that a piece stands for.
  const frame = useRef<HTMLDivElement>(null)
  const [anchors, setAnchors] = useState<Anchors>({})
  const calloutDevices = useMemo(() => {
    if (!fixed || config.callouts === false) return undefined
    const roomOfPiece = new Map((config.decorations ?? []).map(d => [d.id, d.room]))
    return (config.devices ?? [])
      .map(d => ({ entity: d.entity_id, pieces: (d.decorations ?? []).filter(id => roomOfPiece.get(id) === fixed) }))
      .filter(d => d.pieces.length > 0)
  }, [fixed, config.callouts, config.devices, config.decorations])
  const calloutNames = useMemo(() => {
    const out: Record<string, string> = {}
    // The card is the room already, so a name that starts with it goes
    // without: "Ceiling Light", not "Lounge Ceiling Light".
    const roomName = (config.rooms?.find(r => r.id === fixed)?.name ?? '').trim()
    if (hass)
      for (const d of calloutDevices ?? []) {
        const name = entityName(hass, d.entity)
        const short = roomName && name.toLowerCase().startsWith(`${roomName.toLowerCase()} `)
        out[d.entity] = short ? name.slice(roomName.length + 1) : name
      }
    return out
  }, [hass, calloutDevices, config.rooms, fixed])

  // A card set to fill takes the shape of whatever holds it, as the split
  // card's main column does.
  const fill = config.aspect_ratio === 'fill'
  const wide = aspectRatioCss(config.aspect_ratio)
  // A card given one shape keeps it at every width. Only a card given none
  // turns square when it is narrow.
  const narrow = aspectRatioCss(config.aspect_ratio_mobile, config.aspect_ratio ? wide : DEFAULT_ASPECT_RATIO_MOBILE)

  return (
    // No background, border or shadow: nothing says where the card ends and
    // the dashboard begins.
    <ha-card style={{ background: 'none', border: 'none', boxShadow: 'none', height: fill ? '100%' : undefined }}>
      {/* The card's shape follows its own width, not the window's: a card
        in a narrow column on a wide screen is as narrow as one on a phone. */}
      <div
        ref={frame}
        className={cn('@container w-full', fill && 'h-full')}
        onPointerDownCapture={touched}
        onWheelCapture={touched}
        onKeyDownCapture={touched}
      >
        <div
          className={cn(
            'relative w-full overflow-hidden',
            fill ? 'h-full' : 'aspect-(--aspect) @max-[600px]:aspect-(--aspect-narrow)',
          )}
          style={
            {
              '--aspect': wide,
              '--aspect-narrow': narrow,
            } as CSSProperties
          }
        >
          {hasRooms ? (
            <>
              <div
                className={cn('absolute inset-0 transition-opacity ease-in-out', fading ? 'opacity-0' : 'opacity-100')}
                style={{ mask: EDGE_FADE_MASK, WebkitMask: EDGE_FADE_MASK, transitionDuration: `${FLOOR_FADE_MS}ms` }}
              >
                <Scene
                  hass={hass}
                  config={shown}
                  floor={floor}
                  stairs={stairs}
                  onStairs={climb}
                  paused={paused}
                  cameraRef={camera}
                  onPickRoom={fixed ? undefined : showRoom}
                  onPickNothing={fixed ? undefined : showHome}
                  locked={!!fixed}
                  onCameraAway={value => {
                    setAway(value)
                    if (!value) setFocus(null)
                  }}
                  focus={focused}
                  roomFirst={roomFirst}
                  wheelZoom={panel}
                  fpsTicks={fps ? fpsTicks : undefined}
                  onSnapshot={onSnapshot}
                  onReady={onReady}
                  take={take}
                  shot={shot}
                  around={around}
                  anchorDevices={calloutDevices}
                  onAnchors={calloutDevices ? setAnchors : undefined}
                />
              </div>
              {/* Over the view, not under its faded edges, so a label by the
                  edge reads as clearly as one in the middle. */}
              {calloutDevices && hass && (
                <Callouts hass={hass} anchors={anchors} names={calloutNames} host={() => frame.current} />
              )}
              {fps && <FpsBadge ticks={fpsTicks} />}
              {fixed && !take && <ViewArrows view={view} onTurn={setTurn} />}
              {floors.length > 1 && config.floor_switch !== false && !fixed && (
                <FloorSwitch floors={floors} current={floor} all={config.all_floors === true} onPick={pickFloor} />
              )}
              {/* With a room in view, an arrow in the corner takes it back to
                the whole home, for a phone with no back button of its own. Just
                the arrow, faint, over a target big enough for a finger. */}
              {!preview && !fixed && (
                <button
                  type="button"
                  aria-label="Back to the whole home"
                  title="Back to the whole home"
                  tabIndex={focused ? 0 : -1}
                  aria-hidden={!focused}
                  onClick={goHome}
                  className={cn(
                    'duration-slow absolute top-2.5 left-2.5 z-10 grid size-11 cursor-pointer place-items-center rounded-full border-none bg-transparent p-0 text-(--primary-text-color,#e1e1e1) transition [-webkit-tap-highlight-color:transparent] active:scale-90 [&>svg]:size-7',
                    focused ? 'mouse:hover:opacity-100 opacity-60' : 'pointer-events-none opacity-0',
                  )}
                  dangerouslySetInnerHTML={{ __html: arrowLeft }}
                />
              )}
            </>
          ) : (
            <div className="font-sims flex h-full flex-col items-center justify-center gap-1 p-4 text-center">
              <p className="text-sm font-semibold">No rooms yet</p>
              <p className="text-xs opacity-70">Add rooms to the card config to see your diorama.</p>
            </div>
          )}
        </div>
      </div>
    </ha-card>
  )
}
