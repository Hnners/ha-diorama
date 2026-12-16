import { Pass } from 'postprocessing'
import { createContext } from 'react'
import {
  Color,
  LinearSRGBColorSpace,
  Material,
  Mesh,
  MeshBasicMaterial,
  RGBAFormat,
  UnsignedByteType,
  WebGLRenderTarget,
  type Camera,
  type Scene,
  type WebGLRenderer,
} from 'three'
import type { Hatching } from '#/types.ts'

// The hatching a line drawing gives a color of a piece, when it is set by
// hand rather than by how dark the color is. Every part painted with such a
// color is drawn once more, into a picture of its own the size of the view,
// in a plain color that says its hatching; the rest of the room is drawn
// into it too, but with no color, so it still hides what it stands in front
// of. The drawing reads that picture, see lineArt.ts.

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

const saying = new Map<string, MeshBasicMaterial>()

// The material a part with a hatching is drawn in for the hatching picture,
// one for each hatching.
function sayingMaterial(hatching: Hatching, side: Material['side']): MeshBasicMaterial {
  const key = `${hatching.lines}|${hatching.spacing}|${side}`
  let found = saying.get(key)
  if (!found) {
    found = new MeshBasicMaterial({ color: said(hatching), side, toneMapped: false })
    saying.set(key, found)
  }
  return found
}

// Draws the hatching picture before the drawing reads it.
export class HatchPass extends Pass {
  readonly target = new WebGLRenderTarget(1, 1, { type: UnsignedByteType, format: RGBAFormat, depthBuffer: true })
  private readonly room: Scene
  private readonly eye: Camera

  constructor(scene: Scene, camera: Camera) {
    super('HatchPass')
    this.room = scene
    this.eye = camera
    this.needsSwap = false
  }

  render(renderer: WebGLRenderer) {
    const kept = new Map<Mesh, Material | Material[]>()
    const muted = new Set<Material>()
    let any = false
    this.room.traverseVisible(object => {
      const mesh = object as Mesh
      if (!mesh.isMesh) return
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      const hatching = materials.find(m => m.userData.hatching)?.userData.hatching as Hatching | undefined
      if (hatching) {
        any = true
        kept.set(mesh, mesh.material)
        mesh.material = sayingMaterial(hatching, materials[0].side)
      } else {
        for (const m of materials) if (m.colorWrite) muted.add(m)
      }
    })
    const clear = renderer.getClearColor(new Color())
    const clearAlpha = renderer.getClearAlpha()
    renderer.setRenderTarget(this.target)
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    // With nothing set by hand there is nothing to draw: the cleared picture
    // says so everywhere.
    if (any) {
      for (const m of muted) m.colorWrite = false
      const shadows = renderer.shadowMap.autoUpdate
      renderer.shadowMap.autoUpdate = false
      renderer.render(this.room, this.eye)
      renderer.shadowMap.autoUpdate = shadows
      for (const m of muted) m.colorWrite = true
      for (const [mesh, material] of kept) mesh.material = material
    }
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
