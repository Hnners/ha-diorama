import { Pass } from 'postprocessing'
import { createContext } from 'react'
import {
  Color,
  LinearSRGBColorSpace,
  Material,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  RGBAFormat,
  UnsignedByteType,
  WebGLRenderTarget,
  type Camera,
  type Scene,
  type WebGLRenderer,
} from 'three'
import { cutLike } from '#/scene/cutAway.ts'
import type { Hatching } from '#/types.ts'

// What a line drawing is told about a piece beyond how it looks: the
// hatching of a color set by hand rather than by how dark it is, and the
// color a piece that is on is filled with. Each is a picture of its own the
// size of the view, every part it concerns drawn into it in a plain color
// that says it; the rest of the room is drawn into it too, but with no
// color, so it still hides what it stands in front of. The drawing reads
// these pictures, see lineArt.ts.

// The most line directions a hatching has, and the widest spacing, in
// screen pixels, that the picture can say.
export const MOST_LINES = 4
export const WIDEST_SPACING = 24

// Whether the room is drawn as a line drawing, for the materials to know to
// carry their hatching.
export const Drawing = createContext(false)

// The hand set hatching of a piece's colors, by the color, in lower case.
export const Hatches = createContext<Map<string, Hatching> | null>(null)

// The plain color that says a hatching: its line directions and spacing.
function said(hatching: Hatching): Color {
  const lines = Math.min(Math.max(Math.round(hatching.lines), 0), MOST_LINES)
  const spacing = Math.min(Math.max(hatching.spacing, 1), WIDEST_SPACING)
  return new Color().setRGB(lines / MOST_LINES, spacing / WIDEST_SPACING, 0, LinearSRGBColorSpace)
}

const plain = new Map<string, MeshBasicMaterial>()

// A plain material in a color, one for each color and side.
function plainMaterial(color: Color, side: Material['side']): MeshBasicMaterial {
  const key = `${color.getHexString(LinearSRGBColorSpace)}|${side}`
  let found = plain.get(key)
  if (!found) {
    found = new MeshBasicMaterial({ toneMapped: false, side })
    found.color.copy(color)
    plain.set(key, found)
  }
  return found
}

// What color a part is drawn in, from its materials and from the nearest of
// its parents that carries the mark the picture is about, or null for none.
export type Paint = (materials: Material[], carried: unknown) => Color | null

// The key of userData that carries a hatching on a part and what it holds,
// as a room's floor and walls do: null for none set, which stops one from
// further up reaching it.
export const HATCH_MARK = 'hatching'

// The hatching set by hand, carried on a part's own material, or on the part
// or the nearest of its parents that says.
export const hatchPaint: Paint = (materials, carried) => {
  const hatching =
    (materials.find(m => m.userData.hatching)?.userData.hatching as Hatching | undefined) ??
    (carried as Hatching | null | undefined)
  return hatching ? said(hatching) : null
}

// The fill of a piece that is on, carried on the piece as a color.
export const fillPaint: Paint = (_, carried) => (carried instanceof Color ? carried : null)

// Draws one of these pictures before the drawing reads it.
export class PaintPass extends Pass {
  readonly target = new WebGLRenderTarget(1, 1, { type: UnsignedByteType, format: RGBAFormat, depthBuffer: true })
  private readonly room: Scene
  private readonly eye: Camera
  private readonly paint: Paint
  private readonly mark: (object: Object3D) => unknown

  // `mark` is the key of the parents' userData that `paint` is given, or
  // what it is given for each parent.
  constructor(scene: Scene, camera: Camera, paint: Paint, mark: string | ((object: Object3D) => unknown) = '') {
    super('PaintPass')
    this.room = scene
    this.eye = camera
    this.paint = paint
    this.mark = typeof mark === 'function' ? mark : mark ? object => object.userData[mark] : () => undefined
    this.needsSwap = false
  }

  render(renderer: WebGLRenderer) {
    const kept = new Map<Mesh, Material | Material[]>()
    const muted = new Set<Material>()
    let any = false
    const walk = (object: Object3D, carried: unknown) => {
      if (!object.visible) return
      const marked = this.mark(object)
      if (marked !== undefined) carried = marked
      const mesh = object as Mesh
      if (mesh.isMesh) {
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        const color = this.paint(materials, carried)
        if (color) {
          any = true
          kept.set(mesh, mesh.material)
          mesh.material = cutLike(materials[0], plainMaterial(color, materials[0].side))
        } else {
          for (const m of materials) if (m.colorWrite) muted.add(m)
        }
      }
      for (const child of object.children) walk(child, carried)
    }
    walk(this.room, undefined)
    const clear = renderer.getClearColor(new Color())
    const clearAlpha = renderer.getClearAlpha()
    renderer.setRenderTarget(this.target)
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    // With nothing to say there is nothing to draw: the cleared picture says
    // so everywhere.
    if (any) {
      for (const m of muted) m.colorWrite = false
      const shadows = renderer.shadowMap.autoUpdate
      renderer.shadowMap.autoUpdate = false
      renderer.render(this.room, this.eye)
      renderer.shadowMap.autoUpdate = shadows
      for (const m of muted) m.colorWrite = true
    }
    for (const [mesh, material] of kept) mesh.material = material
    renderer.setRenderTarget(null)
    renderer.setClearColor(clear, clearAlpha)
  }

  setSize(width: number, height: number) {
    this.target.setSize(width, height)
  }

  dispose() {
    this.target.dispose()
  }
}
