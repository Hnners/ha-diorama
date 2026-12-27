// Looks at a shape from all around, without a screen or a graphics card, to
// tell which of its triangles can be seen at all, and whether a simpler
// shape still covers what the first one did. Triangles count from their front
// alone, which is how the card draws them.

export type Mesh = { positions: Float32Array; index: Uint32Array }

type View = { x: number[]; y: number[]; z: number[] }

// Directions spread evenly over a ball, with the six straight ones first.
function directions(count: number): number[][] {
  const out = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ]
  const turn = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count
    const r = Math.sqrt(1 - y * y)
    out.push([Math.cos(turn * i) * r, y, Math.sin(turn * i) * r])
  }
  return out
}

// The axes of a view looking back along `z`, right handed, so a triangle
// facing the viewer goes round the same way as it is stored.
function viewAlong(z: number[]): View {
  const up = Math.abs(z[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]
  let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]]
  const l = Math.hypot(x[0], x[1], x[2])
  x = x.map(v => v / l)
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]]
  return { x, y, z }
}

// The ball a shape sits in, which fills each view.
type Ball = { centre: number[]; radius: number }
export function ballOf(positions: Float32Array): Ball {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i++) {
    const a = i % 3
    if (positions[i] < min[a]) min[a] = positions[i]
    if (positions[i] > max[a]) max[a] = positions[i]
  }
  const centre = [0, 1, 2].map(a => (min[a] + max[a]) / 2)
  return { centre, radius: Math.max(Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2, 1e-6) * 1.02 }
}

type Picture = { size: number; depth: Float32Array; id: Int32Array; at: Float32Array }

const NONE = -1e9

// What is nearest the viewer at each point of the picture: how near, and which
// triangle. `at` is where each corner falls, in points, and how near it is.
function draw({ positions, index }: Mesh, view: View, ball: Ball, size: number): Picture {
  const depth = new Float32Array(size * size).fill(NONE)
  const id = new Int32Array(size * size).fill(-1)
  const at = new Float32Array(positions.length)
  const scale = size / (2 * ball.radius)
  for (let i = 0; i < positions.length; i += 3) {
    const a = positions[i] - ball.centre[0]
    const b = positions[i + 1] - ball.centre[1]
    const c = positions[i + 2] - ball.centre[2]
    at[i] = (a * view.x[0] + b * view.x[1] + c * view.x[2] + ball.radius) * scale - 0.5
    at[i + 1] = (a * view.y[0] + b * view.y[1] + c * view.y[2] + ball.radius) * scale - 0.5
    at[i + 2] = a * view.z[0] + b * view.z[1] + c * view.z[2]
  }
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3
    const b = index[t + 1] * 3
    const c = index[t + 2] * 3
    const ax = at[a]
    const ay = at[a + 1]
    const area = (at[b] - ax) * (at[c + 1] - ay) - (at[b + 1] - ay) * (at[c] - ax)
    if (area <= 1e-9) continue
    // How the nearness changes from point to point across it.
    const zx = ((at[b + 2] - at[a + 2]) * (at[c + 1] - ay) - (at[c + 2] - at[a + 2]) * (at[b + 1] - ay)) / area
    const zy = ((at[c + 2] - at[a + 2]) * (at[b] - ax) - (at[b + 2] - at[a + 2]) * (at[c] - ax)) / area
    const top = Math.max(Math.ceil(Math.min(ay, at[b + 1], at[c + 1])), 0)
    const end = Math.min(Math.floor(Math.max(ay, at[b + 1], at[c + 1])), size - 1)
    for (let y = top; y <= end; y++) {
      // The stretch of this row inside the triangle.
      let from = -Infinity
      let to = Infinity
      for (const [p, q] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        const dy = at[q + 1] - at[p + 1]
        const x = at[p] + ((y - at[p + 1]) * (at[q] - at[p])) / dy
        if (dy > 0) to = Math.min(to, x)
        else if (dy < 0) from = Math.max(from, x)
      }
      const last = Math.min(Math.floor(to), size - 1)
      for (let x = Math.max(Math.ceil(from), 0); x <= last; x++) {
        const z = at[a + 2] + (x - ax) * zx + (y - ay) * zy
        const k = y * size + x
        if (z > depth[k]) {
          depth[k] = z
          id[k] = t / 3
        }
      }
    }
  }
  return { size, depth, id, at }
}

const pause = () => new Promise<void>(done => setTimeout(done))

const LOOKS = 90
const FINE = 512
// How far behind what is seen a triangle may lie and still count as seen, in
// meters, for one too small to be the nearest at any point of its own.
const BEHIND = 0.0008

// Which triangles can be seen from outside, from any side.
export async function seenFromOutside(mesh: Mesh): Promise<Uint8Array> {
  const { index } = mesh
  const seen = new Uint8Array(index.length / 3)
  const ball = ballOf(mesh.positions)
  for (const [n, z] of directions(LOOKS).entries()) {
    const { depth, id, at, size } = draw(mesh, viewAlong(z), ball, FINE)
    for (let k = 0; k < id.length; k++) if (id[k] >= 0) seen[id[k]] = 1
    for (let t = 0; t < seen.length; t++) {
      if (seen[t]) continue
      const a = index[t * 3] * 3
      const b = index[t * 3 + 1] * 3
      const c = index[t * 3 + 2] * 3
      const ux = at[b] - at[a]
      const uy = at[b + 1] - at[a + 1]
      const vx = at[c] - at[a]
      const vy = at[c + 1] - at[a + 1]
      const area = ux * vy - uy * vx
      if (area <= 1e-9) continue
      const uz = at[b + 2] - at[a + 2]
      const vz = at[c + 2] - at[a + 2]
      const zx = (uz * vy - vz * uy) / area
      const zy = (vz * ux - uz * vx) / area
      // Too edge on for one point to stand for the rest of it.
      if (Math.abs(zx) + Math.abs(zy) > (8 * ball.radius) / size) continue
      for (const [p, q] of [
        [1 / 3, 1 / 3],
        [0.1, 0.1],
        [0.8, 0.1],
        [0.1, 0.8],
      ]) {
        const x = Math.round(at[a] + ux * p + vx * q)
        const y = Math.round(at[a + 1] + uy * p + vy * q)
        if (x < 0 || y < 0 || x >= size || y >= size) continue
        if (at[a + 2] + (x - at[a]) * zx + (y - at[a + 1]) * zy < depth[y * size + x] - BEHIND) continue
        seen[t] = 1
        break
      }
    }
    if (n % 8 === 7) await pause()
  }
  return seen
}

const COARSE = 200
const CHECKS = 20

export type Watch = { ball: Ball; views: { view: View; depth: Float32Array; id: Int32Array }[] }

// The first shape as seen from all around, to hold simpler ones up to.
export function watchOf(mesh: Mesh): Watch {
  const ball = ballOf(mesh.positions)
  return {
    ball,
    views: directions(CHECKS).map(z => {
      const view = viewAlong(z)
      const { depth, id } = draw(mesh, view, ball, COARSE)
      return { view, depth, id }
    }),
  }
}

// Where a simpler shape no longer covers what was seen of the first one: there
// is a hole there now, or something far behind. For each of the first shape's
// groups of triangles, the share of it gone in the view where it is worst,
// since a panel gone may show from one side alone.
export function lost(watch: Watch, mesh: Mesh, groupOf: Int32Array, groups: number): Float32Array {
  const { ball, views } = watch
  const deep = Math.max(ball.radius * 0.03, 0.004)
  const worst = new Float32Array(groups)
  for (const { view, depth, id } of views) {
    const now = draw(mesh, view, ball, COARSE).depth
    const covered = new Int32Array(groups)
    const gone = new Int32Array(groups)
    for (let y = 1; y < COARSE - 1; y++)
      for (let x = 1; x < COARSE - 1; x++) {
        const k = y * COARSE + x
        if (id[k] < 0) continue
        const group = groupOf[id[k]]
        covered[group]++
        // An edge that moved by a point is no hole.
        let near = NONE
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) near = Math.max(near, now[k + dy * COARSE + dx])
        if (near < depth[k] - deep) gone[group]++
      }
    // A point or two is within what the picture can tell.
    for (let g = 0; g < groups; g++) if (gone[g] > 2) worst[g] = Math.max(worst[g], gone[g] / covered[g])
  }
  return worst
}
