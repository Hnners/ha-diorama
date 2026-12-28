import { distanceToOutline } from '#/decoration/between.ts'
import { Cut, markCut, WHOLE } from '#/scene/cutAway.ts'
import { wallRunsOf } from '#/scene/wallRuns.ts'
import { floorKey, WallHeights } from '#/scene/walls.ts'
import type { Point, RoomConfig } from '#/types.ts'
import { useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Group } from 'three'

// How far under the wall's top a piece is cut, in meters, so the two never
// show through each other.
const UNDER_M = 0.002

// How near its room's outline a piece stands to be in one of its walls.
const IN_WALL_M = 0.4

type Props = {
  room?: RoomConfig
  // Where the piece stands on the plan, and how it is turned, in radians.
  at: Point
  turn: number
  // How high its foot and its top are over the floor.
  base: number
  height: number
  // Whether it hangs down from its foot, as a curtain does from its rail,
  // rather than standing up from it.
  hung?: boolean
  children: ReactNode
}

// A door or a window, or what hangs over one, as tall as the wall it is in
// lets it be: whole while the wall stands over it, and cut off level with the
// wall's top as that sinks to face the camera. In a wall inside the home, which
// always stands low, it stays cut with it. Presses and shadows go with it.
// A piece in no wall at all is left as it is.
export default function SunkInWall({ room, at, turn, base, height, hung = false, children }: Props) {
  const heights = useContext(WallHeights)
  const group = useRef<Group>(null)
  const [x, y] = at
  const floor = floorKey(room)
  const inside = !!room && !room.outdoor && distanceToOutline(at, room.points) <= IN_WALL_M
  useLayoutEffect(() => {
    const runs = heights && wallRunsOf.get(heights)
    const g = group.current
    if (!runs || !g || height <= 0) return
    const cut = new Cut()
    markCut(g, cut)
    const follow = () => {
      const outer = runs.heightAt(floor, [x, y], [Math.sin(turn), -Math.cos(turn)])
      const wall = outer ?? (inside ? heights.uWallLow.value : Infinity)
      // Where its foot is in the scene, whichever floor that is on.
      g.updateWorldMatrix(true, false)
      // A rail just over the top of a wall at its full height stays.
      const whole = hung ? wall >= heights.uWallHigh.value - UNDER_M : wall >= base + height
      cut.at.value = whole ? WHOLE : g.matrixWorld.elements[13] + wall - base - UNDER_M
      cut.take(g)
    }
    follow()
    runs.followers.add(follow)
    return () => {
      runs.followers.delete(follow)
      cut.release()
      markCut(g, null)
    }
  }, [heights, floor, inside, x, y, turn, base, height, hung])
  return <group ref={group}>{children}</group>
}
