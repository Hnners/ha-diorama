import { CAMERA_DIRECTION } from '#/constants.ts'
import type { CameraView } from '#/types.ts'

// The views a room card steps through: the room seen from each of the eight
// compass points in turn, all from the same height and as close, which the
// house sets once for every room. A view is named by the way it looks: the
// first looks north, toward the top of the plan, and each next one a eighth
// of a turn on, clockwise. Plan y maps to -z in the scene.

export const ROOM_VIEW_COUNT = 8
export const VIEW_NAMES = ['North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west']
// How far down the camera looks, in degrees from level, and how close it
// comes, as many times the room fitted to the card, when the house says
// nothing. The angle is the standard view's.
export const DEFAULT_PITCH = Math.round(
  (Math.atan2(CAMERA_DIRECTION[1], Math.hypot(CAMERA_DIRECTION[0], CAMERA_DIRECTION[2])) * 180) / Math.PI,
)
export const DEFAULT_ZOOM = 1

// The direction from what the camera looks at to the camera, for a view.
export function viewDirection(view: number, pitch = DEFAULT_PITCH): [number, number, number] {
  const a = (((view % ROOM_VIEW_COUNT) + ROOM_VIEW_COUNT) % ROOM_VIEW_COUNT) * ((2 * Math.PI) / ROOM_VIEW_COUNT)
  const p = (Math.min(Math.max(pitch, 5), 89) * Math.PI) / 180
  return [-Math.sin(a), Math.tan(p), Math.cos(a)]
}

// The view that looks most nearly the way a saved view does, or the way the
// standard view does when none is saved.
export function nearestView(saved?: CameraView): number {
  const from = saved ? [saved.position[0] - saved.target[0], 0, saved.position[2] - saved.target[2]] : CAMERA_DIRECTION
  const a = Math.atan2(-from[0], from[2])
  const step = (2 * Math.PI) / ROOM_VIEW_COUNT
  return ((Math.round(a / step) % ROOM_VIEW_COUNT) + ROOM_VIEW_COUNT) % ROOM_VIEW_COUNT
}
