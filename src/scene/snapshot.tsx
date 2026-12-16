import { useFrame, useThree, type RootState } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import type { WebGLRenderer } from 'three'

// A picture of the view once it has finished coming in, for a room card to
// show the next time it opens while the 3D view is still being built. The
// view counts as in once it has rested: no frame drawn for a moment, which in
// a view drawn on demand means nothing is left to load or settle. One that
// never rests, with something always moving, is taken after a while anyway.

// How long the view goes without a frame before it counts as rested, and the
// least time after its first frame before that can be, in milliseconds.
const REST_MS = 700
const SOONEST_MS = 1500
// Taken by now whatever moves.
const LATEST_MS = 12_000

// How many frames each canvas has had drawn on it. The effects skip a tick
// now and then to keep to their pace, and a tick they skip leaves nothing on
// the canvas to take: only one they drew on is.
const drawn = new WeakMap<WebGLRenderer, number>()
export function markDrawn(gl: WebGLRenderer) {
  drawn.set(gl, (drawn.get(gl) ?? 0) + 1)
}

function blobOf(dataUrl: string): Blob {
  const [head, body] = dataUrl.split(',')
  const type = /data:([^;]+)/.exec(head)?.[1] ?? 'image/png'
  const bytes = atob(body)
  const out = new Uint8Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) out[i] = bytes.charCodeAt(i)
  return new Blob([out], { type })
}

// `onReady` is told once the view is in, whether or not a picture could be
// taken: a canvas showing an image from another site, like a cover from a
// music service, cannot be read back, and that must never keep the view
// from showing.
// `take`, when given, is handed the view in the tick it is drawn, to take
// what it wants from it rather than the usual picture.
export default function Snapshot({
  onShot,
  onReady,
  take,
}: {
  onShot: (picture: Blob) => void
  onReady: () => void
  take?: (three: RootState) => void
}) {
  const invalidate = useThree(state => state.invalidate)
  const first = useRef<number | null>(null)
  const last = useRef(0)
  const wanted = useRef(false)
  const taken = useRef(false)
  const shot = useRef(onShot)
  const ready = useRef(onReady)
  const seen = useRef(0)
  useEffect(() => {
    shot.current = onShot
    ready.current = onReady
  }, [onShot, onReady])

  // After the frame is drawn, in the same tick, while the picture is still
  // on the canvas: a priority above the effects', which draw at 1.
  useFrame(three => {
    const { gl, invalidate: again } = three
    const count = drawn.get(gl) ?? 0
    const fresh = count !== seen.current
    seen.current = count
    // Only a tick that drew counts, for resting and for the picture.
    if (!fresh) {
      if (wanted.current) again()
      return
    }
    const now = performance.now()
    first.current ??= now
    last.current = now
    if (!wanted.current) return
    wanted.current = false
    taken.current = true
    try {
      if (take) take(three)
      else shot.current(blobOf(gl.domElement.toDataURL('image/webp', 0.85)))
    } catch {
      // A canvas the browser will not read back has no picture to give.
    }
    ready.current()
  }, 2)

  useEffect(() => {
    const timer = setInterval(() => {
      if (taken.current || first.current === null) return
      const now = performance.now()
      const rested = now - last.current > REST_MS && now - first.current > SOONEST_MS
      if (rested || now - first.current > LATEST_MS) {
        wanted.current = true
        invalidate()
      }
    }, 250)
    return () => clearInterval(timer)
  }, [invalidate])
  return null
}
