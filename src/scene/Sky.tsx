import {
  DAYLIGHT_EASE_S,
  SUN_DIRECTION_DEG,
  SUN_ELEVATION_DEG,
  SUN_SHADOW_MAP_PX,
  SUN_SHADOW_MAP_PX_SOFT,
  SUN_SHADOW_MAP_PX_TOUCH,
  SUN_SHADOW_RADIUS,
  SUN_SHADOW_RADIUS_SOFT,
} from '#/constants.ts'
import { backdropLightness } from '#/scene/backdrop.ts'
import { coarseOnly } from '#/scene/device.ts'
import { daylight, sunElevation } from '#/scene/daylight.ts'
import { planBounds } from '#/scene/framing.ts'
import {
  EXPOSURE,
  DAY_AMBIENT_INTENSITY,
  DAY_GROUND_COLOR,
  DAY_HEMISPHERE_INTENSITY,
  DAY_SKY_COLOR,
  DAY_SUN_COLOR,
  DAY_SUN_INTENSITY,
  HORIZON_GROUND_COLOR,
  LIGHT_BACKDROP_AMBIENT_BOOST,
  LIGHT_BACKDROP_HEMISPHERE_BOOST,
  HORIZON_SKY_COLOR,
  HORIZON_SUN_COLOR,
  NIGHT_AMBIENT_INTENSITY,
  NIGHT_GROUND_COLOR,
  NIGHT_HEMISPHERE_INTENSITY,
  NIGHT_SKY_COLOR,
  NIGHT_SUN_COLOR,
  NIGHT_SUN_INTENSITY,
} from '#/theme.ts'
import { lean as isLean, useDevSettings } from '#/lib/devSettings.ts'
import type { HomeAssistant, RoomConfig } from '#/types.ts'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Color, MathUtils, Object3D, type AmbientLight, type DirectionalLight, type HemisphereLight } from 'three'

// What the room is lit as: whatever the sun at the home says, or an hour of
// a plain day, which is what the editor's time of day slider picks.
export type SkyMode = 'auto' | number

// The light the room sits in, which follows the sun at the user's home. It
// is one soft warm wash: a sky above and a floor bounce below, with a sun on
// top of them whose shadows are cut clear, or blurred wide when set to soft.
// At night the wash drops to a dim warm glow and the lamps carry the room.
// How bright the even light of a line drawing is: enough that a white
// surface comes out white, and every other as light as its own color.
const EVEN_AMBIENT_INTENSITY = Math.PI

export default function Sky({
  hass,
  rooms = [],
  mode = 'auto',
  direction = SUN_DIRECTION_DEG,
  fill = 1,
  brightness = 1,
  soft = false,
  even = false,
}: {
  hass: HomeAssistant | null
  rooms?: RoomConfig[]
  mode?: SkyMode
  // Compass bearing the sun comes from, clockwise from the top of the plan.
  direction?: number
  // How bright the fill every room sits in is, as a multiple of the usual.
  fill?: number
  // How bright the whole picture is, as a multiple of the usual.
  brightness?: number
  // Shadows with a soft edge instead of a clear one.
  soft?: boolean
  // White light from every side alike, with no sun and so no shadows, for a
  // line drawing, whose hatching shows each thing's own color, not the
  // light on it. Lamps still light what is round them.
  even?: boolean
}) {
  const lean = isLean(useDevSettings())
  const target = daylight(sunElevation(hass, mode === 'auto' ? undefined : mode))
  const level = useRef(target.level)
  const height = useRef(target.height)
  const ambient = useRef<AmbientLight>(null)
  const hemi = useRef<HemisphereLight>(null)
  const sun = useRef<DirectionalLight>(null)

  // The sun stands over the middle of the flat and covers exactly it, so its
  // shadow map stays fine enough not to speckle a tabletop.
  const { center, reach } = useMemo(() => planBounds(rooms), [rooms])
  const aim = useMemo(() => new Object3D(), [])
  const extent = Math.max(reach * 1.2 + 1, 3)
  // The shadow camera's edges are set as props, and three only rebuilds its
  // projection when told, so a plan that grew kept the old, smaller map.
  useLayoutEffect(() => {
    sun.current?.shadow.camera.updateProjectionMatrix()
  }, [extent, soft])
  // The sun stands on its bearing, at the height it keeps all day, far
  // enough out that its shadow camera clears the flat.
  const where = useMemo(() => {
    const bearing = MathUtils.degToRad(direction)
    const climb = MathUtils.degToRad(SUN_ELEVATION_DEG)
    const away = Math.max(reach * 2 + 8, 14)
    const flat = Math.cos(climb) * away
    return [center[0] + Math.sin(bearing) * flat, Math.sin(climb) * away, center[2] - Math.cos(bearing) * flat] as [
      number,
      number,
      number,
    ]
  }, [center, reach, direction])

  // Night, the horizon and overhead. The light blends along the sun's climb
  // first, from golden to near white, and then fades from night into that.
  const colors = useMemo(
    () => ({
      sky: [new Color(NIGHT_SKY_COLOR), new Color(HORIZON_SKY_COLOR), new Color(DAY_SKY_COLOR)],
      ground: [new Color(NIGHT_GROUND_COLOR), new Color(HORIZON_GROUND_COLOR), new Color(DAY_GROUND_COLOR)],
      sun: [new Color(NIGHT_SUN_COLOR), new Color(HORIZON_SUN_COLOR), new Color(DAY_SUN_COLOR)],
      lit: new Color(),
      mix: new Color(),
    }),
    [],
  )

  // Eased, so sunset arrives as a fade and not as a switch. Frames are
  // drawn on request, so the sun moving asks for one, and the fade asks
  // for the next until it has arrived.
  const invalidate = useThree(state => state.invalidate)
  useEffect(() => {
    invalidate()
  }, [target.level, target.height, invalidate])

  // How light the dashboard behind the card is, read again whenever Home
  // Assistant changes theme. The fill is raised with it, see theme.ts.
  const canvas = useThree(state => state.gl.domElement)
  const themes = hass?.themes
  const backdrop = useMemo(() => backdropLightness(canvas, themes?.darkMode ?? false), [canvas, themes])
  // Starts where the dashboard is, so the card never opens with a fade.
  const lift = useRef(backdrop)
  useEffect(() => {
    invalidate()
  }, [backdrop, invalidate])
  // The fill as set, eased to like the rest so a slider drag glides.
  const filled = useRef(fill)
  useEffect(() => {
    invalidate()
  }, [fill, invalidate])

  // The picture as a whole is made brighter as it is laid on the screen, so
  // what is lit and what is in shadow stay as far apart as they were.
  useEffect(() => {
    invalidate()
  }, [brightness, invalidate])
  useFrame(state => {
    state.gl.toneMappingExposure = EXPOSURE * brightness
  })

  const settled = useRef(false)
  useEffect(() => {
    settled.current = false
    invalidate()
  }, [even, invalidate])
  useFrame((_, delta) => {
    // Once the light has arrived it is left alone until the sun moves.
    const arrived =
      Math.abs(target.level - level.current) < 1e-4 &&
      Math.abs(target.height - height.current) < 1e-4 &&
      Math.abs(backdrop - lift.current) < 1e-4 &&
      Math.abs(fill - filled.current) < 1e-4
    if (arrived && settled.current) return
    settled.current = arrived
    if (!arrived) invalidate()
    const k = 1 - Math.exp(-delta / DAYLIGHT_EASE_S)
    level.current += (target.level - level.current) * k
    height.current += (target.height - height.current) * k
    lift.current += (backdrop - lift.current) * k
    filled.current += (fill - filled.current) * Math.min(1, k * 4)
    const day = level.current
    const up = height.current
    const between = (night: number, light: number) => night + (light - night) * day
    const raised = (boost: number) => 1 + (boost - 1) * lift.current
    // Golden along the horizon, near white overhead, then faded toward the
    // night wash as the sun goes down.
    const tint = (set: Color[]) => colors.mix.lerpColors(set[0], colors.lit.lerpColors(set[1], set[2], up), day)
    if (even) {
      if (ambient.current) {
        ambient.current.intensity = EVEN_AMBIENT_INTENSITY
        ambient.current.color.set('#ffffff')
      }
      if (hemi.current) hemi.current.intensity = 0
      if (sun.current) sun.current.intensity = 0
      return
    }
    if (ambient.current) {
      ambient.current.intensity =
        between(NIGHT_AMBIENT_INTENSITY, DAY_AMBIENT_INTENSITY) * raised(LIGHT_BACKDROP_AMBIENT_BOOST) * filled.current
      ambient.current.color.copy(tint(colors.sky))
    }
    if (hemi.current) {
      hemi.current.intensity =
        between(NIGHT_HEMISPHERE_INTENSITY, DAY_HEMISPHERE_INTENSITY) *
        raised(LIGHT_BACKDROP_HEMISPHERE_BOOST) *
        filled.current
      hemi.current.color.copy(tint(colors.sky))
      hemi.current.groundColor.copy(tint(colors.ground))
    }
    if (sun.current) {
      sun.current.intensity = between(NIGHT_SUN_INTENSITY, DAY_SUN_INTENSITY)
      sun.current.color.copy(tint(colors.sun))
    }
  })
  // The light is aimed at the middle of the flat rather than at the
  // scene's origin, which a flat drawn off to one side is not.
  useLayoutEffect(() => {
    aim.position.set(center[0], center[1], center[2])
    aim.updateMatrixWorld()
    if (sun.current) sun.current.target = aim
  }, [aim, center, soft])

  const mapPx = soft ? SUN_SHADOW_MAP_PX_SOFT : coarseOnly() ? SUN_SHADOW_MAP_PX_TOUCH : SUN_SHADOW_MAP_PX
  return (
    <>
      <ambientLight ref={ambient} intensity={DAY_AMBIENT_INTENSITY} color={DAY_SKY_COLOR} />
      <hemisphereLight
        ref={hemi}
        intensity={DAY_HEMISPHERE_INTENSITY}
        color={DAY_SKY_COLOR}
        groundColor={DAY_GROUND_COLOR}
      />
      <directionalLight
        // A new one for another size of map, which is only made once.
        key={mapPx}
        ref={sun}
        position={where}
        intensity={DAY_SUN_INTENSITY}
        color={DAY_SUN_COLOR}
        // Performance mode, on a phone or tablet, leaves the sun without one.
        castShadow={!lean && !even}
        shadow-mapSize={[mapPx, mapPx]}
        shadow-radius={soft ? SUN_SHADOW_RADIUS_SOFT : SUN_SHADOW_RADIUS}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-extent}
        shadow-camera-right={extent}
        shadow-camera-top={extent}
        shadow-camera-bottom={-extent}
        shadow-camera-near={0.5}
        shadow-camera-far={extent * 2 + 24}
      />
    </>
  )
}
