import type { RootState } from '@react-three/fiber'
import { Box3, Color, LinearSRGBColorSpace, Vector2, Vector3, type Object3D } from 'three'
import { shownBox } from '#/scene/cutAway.ts'
import { PaintPass } from '#/scene/hatch.ts'

// A room card's view, taken apart for the pre-drawn card, which puts it back
// together without three.js: the drawing's ink on its own, which pieces
// stand where, and where each device's label points. See src/flat.

// The paper and ink of a line drawing, as lineArt.ts draws them, by how
// light they are, to tell the ink from the paper in the picture taken.
const PAPER_LIGHT = 0.985
const INK_LIGHT = 0.086
const INK = [22, 22, 22]
const INK_STEPS = 6

export type Layers = {
  // The size of the view, in the card's own pixels.
  width: number
  height: number
  // The ink, lines and hatching, on nothing, at the screen's full sharpness.
  ink: Blob
  // At the card's own pixels: red the number of the piece there, from 1,
  // and green 255 where there is paper at all.
  mask: Blob
  // Each numbered piece's middle and reach, as shares of the view's width
  // and height, measured from where it shows.
  pieces: Record<number, { x: number; y: number; r: number }>
  // Where each device's label points, as shares of the view's width and height.
  anchors: Record<string, { x: number; y: number }>
}

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

const pngOf = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((done, fail) => canvas.toBlob(b => (b ? done(b) : fail(new Error('No picture'))), 'image/png'))

// Where each device's label points: the middle of its pieces, a little above
// their centre, the same as a live room card's, see anchors.tsx.
function anchorsOf(three: RootState, devices: { entity: string; pieces: string[] }[]) {
  const named = new Map<string, Object3D>()
  three.scene.traverse(object => {
    if (object.name.startsWith('decoration:')) named.set(object.name.slice('decoration:'.length), object)
  })
  const box = new Box3()
  const part = new Box3()
  const out: Layers['anchors'] = {}
  for (const device of devices) {
    box.makeEmpty()
    for (const id of device.pieces) {
      const group = named.get(id)
      if (group) box.union(shownBox(group, part))
    }
    if (box.isEmpty()) continue
    const centre = box.getCenter(new Vector3())
    centre.y = box.min.y + (box.max.y - box.min.y) * 0.6
    centre.project(three.camera)
    if (centre.z > 1) continue
    out[device.entity] = { x: (centre.x + 1) / 2, y: (1 - centre.y) / 2 }
  }
  return out
}

// Taken in the tick the view was drawn in, while its picture is still on the
// canvas. `pieces` are the ones to number, in order, from 1.
export function takeLayers(
  three: RootState,
  pieces: string[],
  devices: { entity: string; pieces: string[] }[],
): Promise<Layers> {
  const { gl, scene, camera, size } = three
  const drawing = gl.domElement.toDataURL('image/png')

  // Every numbered piece in a plain color that says its number, hidden by
  // whatever stands in front of it.
  const numbers = new Map(pieces.map((id, i) => [id, i + 1]))
  const colors = new Map<number, Color>()
  const pass = new PaintPass(
    scene,
    camera,
    (_, carried) => {
      if (typeof carried !== 'number') return null
      let color = colors.get(carried)
      if (!color) colors.set(carried, (color = new Color().setRGB(carried / 255, 0, 0, LinearSRGBColorSpace)))
      return color
    },
    object =>
      object.name.startsWith('decoration:') ? numbers.get(object.name.slice('decoration:'.length)) : undefined,
  )
  const buffer = gl.getDrawingBufferSize(new Vector2())
  const [w, h] = [buffer.x, buffer.y]
  pass.setSize(w, h)
  pass.render(gl)
  const said = new Uint8Array(w * h * 4)
  gl.readRenderTargetPixels(pass.target, 0, 0, w, h, said)
  pass.dispose()
  const anchors = anchorsOf(three, devices)

  return (async () => {
    const image = await createImageBitmap(await (await fetch(drawing)).blob())
    const read = canvasOf(w, h).getContext('2d', { willReadFrequently: true })!
    read.drawImage(image, 0, 0)
    const px = read.getImageData(0, 0, w, h).data

    // The ink, by how far each pixel is from the paper toward the ink.
    const inkCanvas = canvasOf(w, h)
    const inkCtx = inkCanvas.getContext('2d')!
    const ink = inkCtx.createImageData(w, h)
    for (let i = 0; i < w * h; i++) {
      const o = i * 4
      if (px[o + 3] < 128) continue
      const light = (0.2126 * px[o] + 0.7152 * px[o + 1] + 0.0722 * px[o + 2]) / 255
      const cover = Math.min(Math.max((PAPER_LIGHT - light) / (PAPER_LIGHT - INK_LIGHT), 0), 1)
      if (cover < 0.02) continue
      ink.data[o] = INK[0]
      ink.data[o + 1] = INK[1]
      ink.data[o + 2] = INK[2]
      // In a few steps of softness, which the eye cannot tell from more
      // and which squeezes into a far smaller picture.
      ink.data[o + 3] = Math.round(cover * INK_STEPS) * (255 / INK_STEPS)
    }
    inkCtx.putImageData(ink, 0, 0)

    // The numbers and the paper at the card's own pixels, from the middle of
    // each. The numbers' rows come bottom first.
    const W = Math.round(size.width)
    const H = Math.round(size.height)
    const maskCanvas = canvasOf(W, H)
    const maskCtx = maskCanvas.getContext('2d')!
    const mask = maskCtx.createImageData(W, H)
    const sums = new Map<number, { x: number; y: number; n: number; x0: number; x1: number; y0: number; y1: number }>()
    for (let y = 0; y < H; y++) {
      const sy = Math.min(Math.floor(((y + 0.5) / H) * h), h - 1)
      for (let x = 0; x < W; x++) {
        const sx = Math.min(Math.floor(((x + 0.5) / W) * w), w - 1)
        const number = said[((h - 1 - sy) * w + sx) * 4]
        const paper = px[(sy * w + sx) * 4 + 3] >= 128
        const o = (y * W + x) * 4
        mask.data[o] = number
        mask.data[o + 1] = paper ? 255 : 0
        mask.data[o + 3] = 255
        if (!number) continue
        const s = sums.get(number) ?? { x: 0, y: 0, n: 0, x0: x, x1: x, y0: y, y1: y }
        s.x += x
        s.y += y
        s.n++
        s.x0 = Math.min(s.x0, x)
        s.x1 = Math.max(s.x1, x)
        s.y0 = Math.min(s.y0, y)
        s.y1 = Math.max(s.y1, y)
        sums.set(number, s)
      }
    }
    maskCtx.putImageData(mask, 0, 0)
    const placed: Layers['pieces'] = {}
    for (const [number, s] of sums)
      placed[number] = { x: s.x / s.n / W, y: s.y / s.n / H, r: Math.max(s.x1 - s.x0, s.y1 - s.y0) / 2 / W }

    return { width: W, height: H, ink: await pngOf(inkCanvas), mask: await pngOf(maskCanvas), pieces: placed, anchors }
  })()
}
