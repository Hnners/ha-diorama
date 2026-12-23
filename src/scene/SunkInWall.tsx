import { distanceToOutline } from '#/decoration/between.ts'
import { wallRunsOf } from '#/scene/wallRuns.ts'
import { floorKey, WallHeights } from '#/scene/walls.ts'
import type { Point, RoomConfig } from '#/types.ts'
import { useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Group } from 'three'

// How flat a piece gets when its wall sinks under the whole of it, like a
// window over a wall lower than its sill, in meters. It then lies just
// inside the wall's top, out of sight.
const FLAT_M = 0.01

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
  children: ReactNode
}

// A door or a window, or what hangs over one, as tall as the wall it is in
// lets it be: whole while the wall stands over it, and folded down with the
// wall as that sinks to face the camera. In a wall inside the home, which
// always stands low, it stays low with it. Presses and shadows go with it.
// A piece in no wall at all is left as it is.
export default function SunkInWall({ room, at, turn, base, height, children }: Props) {
  const heights = useContext(WallHeights)
  const group = useRef<Group>(null)
  const [x, y] = at
  const floor = floorKey(room)
  const inside = !!room && !room.outdoor && distanceToOutline(at, room.points) <= IN_WALL_M
  useLayoutEffect(() => {
    const runs = heights && wallRunsOf.get(heights)
    const g = group.current
    if (!runs || !g || height <= 0) return
    const follow = () => {
      const outer = runs.heightAt(floor, [x, y], [Math.sin(turn), -Math.cos(turn)])
      const wall = outer ?? (inside ? heights.uWallLow.value : Infinity)
      const top = Math.min(base + height, wall)
      const tall = Math.max(top - base, FLAT_M)
      g.scale.y = tall / height
      g.position.y = Math.min(top - tall - base, 0)
    }
    follow()
    runs.followers.add(follow)
    return () => {
      runs.followers.delete(follow)
      g.scale.y = 1
      g.position.y = 0
    }
  }, [heights, floor, inside, x, y, turn, base, height])
  return <group ref={group}>{children}</group>
}
