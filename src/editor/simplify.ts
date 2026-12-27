import { ballOf, lost, seenFromOutside, watchOf, type Mesh } from '#/editor/sight.ts'
import { decodeShape, encodeShape, type Shape, type ShapePart } from '#/scene/decor/modelShape.ts'
import type { ModelConfig } from '#/types.ts'
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js'

// A model with fewer triangles, for a model that is heavier to draw than it
// needs to be at the size it is seen. What cannot be seen from outside goes
// first, like the insides of a drawer or the backs of its screws. What is
// left is made simpler board by board, each only as far as it stays close to
// its shape. The result is then looked at from all around, and a board with
// anything missing is made again in finer detail until nothing is.

export type Simplified = { parts: ModelConfig['parts']; triangles: number }

// How far a surface may move, from the finest to the lightest, as a share of
// the model's size.
const STEPS = [0, 0.0005, 0.001, 0.002, 0.004, 0.007]
// What each is called, the first with only what is out of sight taken away.
export const LEVELS = ['Unseen parts removed', 'Finest', 'Fine', 'Medium', 'Light', 'Lightest']
// The share of a board that may go from sight before it is made finer.
const MISSING = 0.02

// The whole model as one mesh, with the part each corner is of. Corners split
// at a seam meet again: the stored corners are 16 bit steps across the
// model, so a seam's two copies are equal. Parts stay apart.
function wholeOf(parts: ShapePart[]): { mesh: Mesh; partOf: number[] } {
  const positions: number[] = []
  const index: number[] = []
  const partOf: number[] = []
  for (const [n, part] of parts.entries()) {
    const known = new Map<string, number>()
    const at: number[] = []
    for (let i = 0; i < part.positions.length; i += 3) {
      const [x, y, z] = part.positions.subarray(i, i + 3)
      const key = `${x},${y},${z}`
      let to = known.get(key)
      if (to === undefined) {
        to = partOf.length
        known.set(key, to)
        positions.push(x, y, z)
        partOf.push(n)
      }
      at.push(to)
    }
    for (let i = 0; i < part.index.length; i += 3) {
      const [a, b, c] = [at[part.index[i]], at[part.index[i + 1]], at[part.index[i + 2]]]
      if (a !== b && b !== c && c !== a) index.push(a, b, c)
    }
  }
  return { mesh: { positions: new Float32Array(positions), index: new Uint32Array(index) }, partOf }
}

function only({ positions, index }: Mesh, keep: Uint8Array): Mesh {
  const out: number[] = []
  for (let t = 0; t < keep.length; t++) if (keep[t]) out.push(index[t * 3], index[t * 3 + 1], index[t * 3 + 2])
  return { positions, index: new Uint32Array(out) }
}

// The mesh taken apart into its boards: triangles that meet at an edge no
// third one shares. Where more meet, as where a shelf runs into a side, it
// comes apart, since such an edge can not be simplified across.
function boardsOf({ index }: Mesh): { groupOf: Int32Array; boards: Uint32Array[] } {
  const count = index.length / 3
  const up = Int32Array.from({ length: count }, (_, i) => i)
  const top = (t: number) => {
    while (up[t] !== t) {
      up[t] = up[up[t]]
      t = up[t]
    }
    return t
  }
  const edges = new Map<string, number[]>()
  for (let t = 0; t < count; t++)
    for (let i = 0; i < 3; i++) {
      const a = index[t * 3 + i]
      const b = index[t * 3 + ((i + 1) % 3)]
      const key = a < b ? `${a}_${b}` : `${b}_${a}`
      const list = edges.get(key)
      if (list) list.push(t)
      else edges.set(key, [t])
    }
  for (const list of edges.values()) if (list.length === 2) up[top(list[0])] = top(list[1])
  const number = new Map<number, number>()
  const groupOf = new Int32Array(count)
  const corners: number[][] = []
  for (let t = 0; t < count; t++) {
    const root = top(t)
    let group = number.get(root)
    if (group === undefined) {
      group = corners.length
      number.set(root, group)
      corners.push([])
    }
    groupOf[t] = group
    corners[group].push(index[t * 3], index[t * 3 + 1], index[t * 3 + 2])
  }
  return { groupOf, boards: corners.map(c => new Uint32Array(c)) }
}

function join(lists: Uint32Array[]) {
  const out = new Uint32Array(lists.reduce((sum, l) => sum + l.length, 0))
  let at = 0
  for (const list of lists) {
    out.set(list, at)
    at += list.length
  }
  return out
}

// Back into parts, each with only the corners it still uses.
function partsFrom({ positions, index }: Mesh, partOf: number[], parts: ShapePart[]): ShapePart[] {
  return parts.flatMap((part, n) => {
    const known = new Map<number, number>()
    const kept: number[] = []
    const own: number[] = []
    for (let i = 0; i < index.length; i += 3) {
      if (partOf[index[i]] !== n) continue
      for (let j = i; j < i + 3; j++) {
        let to = known.get(index[j])
        if (to === undefined) {
          to = known.size
          known.set(index[j], to)
          kept.push(...positions.subarray(index[j] * 3, index[j] * 3 + 3))
        }
        own.push(to)
      }
    }
    // A part wholly out of sight stays as it was, so its color and its glow
    // still have something to go on.
    if (own.length === 0) return [part]
    // Stored with 16 bit indexes while they fit, as the card reads them.
    const wide = known.size > 65536
    return [
      { name: part.name, positions: new Float32Array(kept), index: wide ? new Uint32Array(own) : new Uint16Array(own) },
    ]
  })
}

const pause = () => new Promise<void>(done => setTimeout(done))

// The model at every level of detail, from all that can be seen of it to the
// lightest that still has nothing missing. `live` says whether they are still
// wanted, asked now and then along the way.
export async function simplerModels(model: ModelConfig, live = () => true): Promise<Simplified[]> {
  await MeshoptSimplifier.ready
  const shape = decodeShape(model)
  if (shape.parts.length === 0) throw new Error('This model has no shape stored in the card to simplify.')
  const { mesh: whole, partOf } = wholeOf(shape.parts)
  const mesh = only(whole, await seenFromOutside(whole))
  const size = ballOf(mesh.positions).radius * 2
  const { groupOf, boards } = boardsOf(mesh)
  const watch = watchOf(mesh)
  // Each board at each step, made when it is first asked for.
  const made = boards.map(board => [board] as (Uint32Array | undefined)[])
  const boardAt = (g: number, step: number) =>
    (made[g][step] ??= MeshoptSimplifier.simplify(boards[g], mesh.positions, 3, 0, STEPS[step] * size, [
      'ErrorAbsolute',
    ])[0] as Uint32Array)
  const out: Simplified[] = []
  for (let level = 0; level < STEPS.length; level++) {
    const steps = boards.map(() => level)
    let next: Mesh
    for (;;) {
      if (!live()) return out
      next = { positions: mesh.positions, index: join(steps.map((step, g) => boardAt(g, step))) }
      if (level === 0) break
      let finer = false
      lost(watch, next, groupOf, boards.length).forEach((share, g) => {
        if (share <= MISSING || steps[g] === 0) return
        steps[g]--
        finer = true
      })
      await pause()
      if (!finer) break
    }
    // Made simpler, a board can hide what it only half hid before.
    if (level > 0) next = only(next, await seenFromOutside(next))
    const parts = partsFrom(next, partOf, shape.parts)
    const done: Shape = { size: shape.size, parts, triangles: parts.reduce((sum, p) => sum + p.index.length / 3, 0) }
    // Never heavier than the level before it.
    const before = out.at(-1)
    out.push(
      before && before.triangles <= done.triangles ? before : { parts: encodeShape(done), triangles: done.triangles },
    )
  }
  return out
}
