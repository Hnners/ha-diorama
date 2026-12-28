import { shownBox } from '#/scene/cutAway.ts'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { Box3, Vector3, type Object3D } from 'three'

// Where on the card each device of a room card shows, for its callout to
// point at: the middle of the pieces that stand for it, a little above
// their centre, projected onto the screen. Worked out again as the frames
// are drawn, which for a room card's still camera is only while it loads
// and when the card changes size, and handed on only when one has moved.

export type Anchor = { x: number; y: number }
export type Anchors = Record<string, Anchor>

// How often the pieces' sizes are measured again, in seconds, as a model
// loaded from a file only has its size once it has arrived.
const MEASURE_S = 1

const box = new Box3()
const part = new Box3()
const point = new Vector3()

export default function DeviceAnchors({
  devices,
  onAnchors,
}: {
  // Each device by its entity, with the pieces that stand for it.
  devices: { entity: string; pieces: string[] }[]
  onAnchors: (anchors: Anchors) => void
}) {
  const scene = useThree(state => state.scene)
  const camera = useThree(state => state.camera)
  const size = useThree(state => state.size)
  const centres = useRef(new Map<string, Vector3>())
  const measured = useRef(-Infinity)
  const last = useRef<Anchors>({})
  const tell = useRef(onAnchors)
  useEffect(() => {
    tell.current = onAnchors
  }, [onAnchors])
  // A new set of devices is measured at once.
  useEffect(() => {
    measured.current = -Infinity
  }, [devices])

  useFrame(({ clock }) => {
    if (clock.elapsedTime - measured.current > MEASURE_S) {
      measured.current = clock.elapsedTime
      const named = new Map<string, Object3D>()
      scene.traverse(object => {
        if (object.name.startsWith('decoration:')) named.set(object.name.slice('decoration:'.length), object)
      })
      centres.current.clear()
      for (const device of devices) {
        box.makeEmpty()
        for (const id of device.pieces) {
          const group = named.get(id)
          if (group) box.union(shownBox(group, part))
        }
        if (box.isEmpty()) continue
        const centre = box.getCenter(new Vector3())
        centre.y = box.min.y + (box.max.y - box.min.y) * 0.6
        centres.current.set(device.entity, centre)
      }
    }
    const next: Anchors = {}
    let moved = Object.keys(last.current).length !== centres.current.size
    for (const [entity, centre] of centres.current) {
      point.copy(centre).project(camera)
      // Behind the camera, it has nowhere on the card to be.
      if (point.z > 1) continue
      const at = { x: ((point.x + 1) / 2) * size.width, y: ((1 - point.y) / 2) * size.height }
      next[entity] = at
      const was = last.current[entity]
      if (!was || Math.abs(was.x - at.x) > 0.5 || Math.abs(was.y - at.y) > 0.5) moved = true
    }
    if (!moved) return
    last.current = next
    tell.current(next)
  })
  return null
}
