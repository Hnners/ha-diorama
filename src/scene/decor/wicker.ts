import {
  BoxGeometry,
  CanvasTexture,
  DoubleSide,
  FrontSide,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  type BufferAttribute,
  type BufferGeometry,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// The weave of rattan garden furniture: flat strands going over and under
// one another in a basket weave, drawn once on a small canvas in shades of
// grey, so the piece's own color tints it, and used for its bumps too.
// Every rattan piece shares the one texture, and one material per color.

// How many times the weave's tile fits in a meter. Each tile holds four
// strands each way, so a strand is about two centimeters wide.
export const WEAVE_PER_M = 12

const TILE_PX = 128
const STRANDS = 4

let weave: CanvasTexture | null = null

function weaveTexture(): CanvasTexture {
  if (weave) return weave
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = TILE_PX
  const g = canvas.getContext('2d')!
  // The gaps between strands, in shadow.
  g.fillStyle = '#8c8c8c'
  g.fillRect(0, 0, TILE_PX, TILE_PX)
  const cell = TILE_PX / STRANDS
  const inset = cell * 0.08
  for (let row = 0; row < STRANDS; row++) {
    for (let col = 0; col < STRANDS; col++) {
      const x = col * cell
      const y = row * cell
      // In each cell either the strand running across or the one running
      // up is on top, turn about, which is what makes it a weave.
      const across = (row + col) % 2 === 0
      const shade = across
        ? g.createLinearGradient(x, y + inset, x, y + cell - inset)
        : g.createLinearGradient(x + inset, y, x + cell - inset, y)
      shade.addColorStop(0, '#d0d0d0')
      shade.addColorStop(0.45, '#ffffff')
      shade.addColorStop(1, '#c4c4c4')
      g.fillStyle = shade
      if (across) g.fillRect(x - 1, y + inset, cell + 2, cell - inset * 2)
      else g.fillRect(x + inset, y - 1, cell - inset * 2, cell + 2)
    }
  }
  weave = new CanvasTexture(canvas)
  weave.wrapS = weave.wrapT = RepeatWrapping
  weave.colorSpace = SRGBColorSpace
  weave.minFilter = LinearMipmapLinearFilter
  weave.anisotropy = 4
  return weave
}

const materials = new Map<string, MeshStandardMaterial>()

// The woven material in a color, the same one for every piece that asks for
// it. `inside` shows both faces, for a shell such as an egg chair's that is
// seen into.
export function wickerMaterial(color: string, inside = false): MeshStandardMaterial {
  const key = `${color}:${inside}`
  let material = materials.get(key)
  if (!material) {
    const map = weaveTexture()
    material = new MeshStandardMaterial({
      color,
      map,
      bumpMap: map,
      bumpScale: 0.8,
      roughness: 0.78,
      side: inside ? DoubleSide : FrontSide,
    })
    materials.set(key, material)
  }
  return material
}

// A woven box, `size` across, up and deep, its middle at `at`. Its texture
// coordinates are in meters times the weave's density, so the weave is the
// same size on every face of every box.
export type Woven = { size: [number, number, number]; at: [number, number, number] }

function wovenBox({ size: [w, h, d], at: [x, y, z] }: Woven): BufferGeometry {
  const box = new BoxGeometry(w, h, d)
  const uv = box.getAttribute('uv') as BufferAttribute
  // The faces in order: +x, -x, +y, -y, +z, -z, four corners each, and the
  // width and height of each in meters.
  const faces: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ]
  faces.forEach(([fu, fv], face) => {
    for (let i = face * 4; i < face * 4 + 4; i++) {
      uv.setXY(i, uv.getX(i) * fu * WEAVE_PER_M, uv.getY(i) * fv * WEAVE_PER_M)
    }
  })
  box.translate(x, y, z)
  return box
}

// The woven boxes of a piece as one geometry, so its whole frame is drawn at
// once.
export function wovenBoxes(parts: Woven[]): BufferGeometry {
  const merged = mergeGeometries(parts.map(wovenBox))
  return merged
}

// Scales a geometry's texture coordinates, from 0 to 1 over its length each
// way, to the weave's density over `across` and `up` meters.
export function weaveOver(geometry: BufferGeometry, across: number, up: number) {
  const uv = geometry.getAttribute('uv') as BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * across * WEAVE_PER_M, uv.getY(i) * up * WEAVE_PER_M)
  }
  uv.needsUpdate = true
  return geometry
}
