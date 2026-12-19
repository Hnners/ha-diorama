import { fillOf } from '#/scene/fill.ts'
import { kelvinToRgb, signalValues } from '#/signals.ts'
import type { HomeAssistant } from '#/types.ts'
import type { FlatMeta, FlatPiece } from '#/flat/meta.ts'

// The pre-drawn room put back together: the paper, a soft glow round each
// light that is on, each piece that is on filled with its color, and the ink
// over all of it. Only the paper, glows and fills are drawn here; the ink is
// a picture laid on top.

const PAPER = '#fbfbf9'
// How strong a light's glow is at its middle, and how far it reaches, as
// many times the light's own reach, and at least a share of the width.
const GLOW_ALPHA = 0.9
// How far the halo round a light's outline spreads, in the card's own pixels.
const GLOW_BLUR = 10

// The mask taken apart: the paper alone, and each numbered piece alone, both
// as white shapes on nothing, at the mask's size.
export type Cutouts = { paper: HTMLCanvasElement; pieces: Map<number, HTMLCanvasElement>; numbers: Uint8ClampedArray }

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

export function cutOut(mask: ImageData, wanted: number[]): Cutouts {
  const { width, height, data } = mask
  const paper = new ImageData(width, height)
  const shapes = new Map(wanted.map(n => [n, new ImageData(width, height)]))
  const numbers = new Uint8ClampedArray(width * height)
  for (let i = 0; i < width * height; i++) {
    const o = i * 4
    numbers[i] = data[o]
    if (data[o + 1] > 127) paper.data.set([255, 255, 255, 255], o)
    shapes.get(data[o])?.data.set([255, 255, 255, 255], o)
  }
  const draw = (image: ImageData) => {
    const canvas = canvasOf(width, height)
    canvas.getContext('2d')!.putImageData(image, 0, 0)
    return canvas
  }
  return { paper: draw(paper), pieces: new Map([...shapes].map(([n, image]) => [n, draw(image)])), numbers }
}

function rgbOf(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex)
  return m ? [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255] : [1, 1, 1]
}

// Whether a piece fills and glows as a light does: a light, or any piece
// with a light behind it, as a tree's lights.
const lightLike = (piece: FlatPiece) => piece.light || (piece.entity?.startsWith('light.') ?? false)

// Whether a piece is on, and the color it is lit in, 0 to 1 each, from its
// device, or as it was left with none. `guess` stands for the device until
// it says otherwise.
export function pieceState(hass: HomeAssistant, piece: FlatPiece, guess?: boolean) {
  if (piece.entity) {
    const v = signalValues(hass, piece.entity)
    const on = guess ?? v.on ?? false
    const lit: [number, number, number] = v.color
      ? [v.color[0] / 255, v.color[1] / 255, v.color[2] / 255]
      : v.warmth
        ? kelvinToRgb(v.warmth)
        : rgbOf(piece.color)
    return { on, lit, level: v.level }
  }
  const tint = piece.rest?.tint
  const lit = tint ? (tint.mode === 'color' ? rgbOf(tint.hex) : kelvinToRgb(tint.kelvin)) : rgbOf(piece.color)
  return { on: piece.rest?.on ?? false, lit, level: undefined }
}

// The paper, glows and fills, at the size of `target`, which matches the
// ink's.
export function paint(
  target: HTMLCanvasElement,
  meta: FlatMeta,
  cut: Cutouts,
  hass: HomeAssistant,
  guesses: ReadonlyMap<string, boolean>,
) {
  const { width, height } = target
  const ctx = target.getContext('2d')!
  ctx.clearRect(0, 0, width, height)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'

  // The paper, from its shape.
  ctx.globalCompositeOperation = 'source-over'
  ctx.drawImage(cut.paper, 0, 0, width, height)
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = PAPER
  ctx.fillRect(0, 0, width, height)
  ctx.globalCompositeOperation = 'source-over'

  const lit = meta.pieces.flatMap(piece => {
    const state = pieceState(hass, piece, piece.entity ? guesses.get(piece.entity) : undefined)
    const fill = fillOf(piece.fill, lightLike(piece), state.on, state.lit)
    return fill ? [{ piece, fill, level: state.level }] : []
  })
  if (lit.length === 0) return

  // The glows: a soft halo round each light's own outline, in its color,
  // under its fill and its lines.
  const halo = canvasOf(width, height)
  const h = halo.getContext('2d')!
  h.imageSmoothingEnabled = true
  for (const { piece, fill, level } of lit) {
    const cutout = cut.pieces.get(piece.n)
    if (!lightLike(piece) || !cutout) continue
    h.globalCompositeOperation = 'source-over'
    h.clearRect(0, 0, width, height)
    h.drawImage(cutout, 0, 0, width, height)
    h.globalCompositeOperation = 'source-in'
    h.fillStyle = fill
    h.fillRect(0, 0, width, height)
    const [r, g, b] = rgbOf(fill).map(v => Math.round(v * 255))
    const strength = GLOW_ALPHA * Math.max(level ?? 1, 0.5)
    ctx.save()
    ctx.shadowColor = `rgba(${r},${g},${b},${strength})`
    ctx.shadowBlur = GLOW_BLUR * (width / meta.width)
    // Twice over, for a halo that holds its color close to the outline.
    ctx.drawImage(halo, 0, 0)
    ctx.drawImage(halo, 0, 0)
    ctx.restore()
  }

  // Each piece that is on, filled with its color.
  const shape = canvasOf(width, height)
  const s = shape.getContext('2d')!
  s.imageSmoothingEnabled = true
  for (const { piece, fill } of lit) {
    const cutout = cut.pieces.get(piece.n)
    if (!cutout) continue
    s.globalCompositeOperation = 'source-over'
    s.clearRect(0, 0, width, height)
    s.drawImage(cutout, 0, 0, width, height)
    s.globalCompositeOperation = 'source-in'
    s.fillStyle = fill
    s.fillRect(0, 0, width, height)
    ctx.drawImage(shape, 0, 0)
  }
}

// How far round a press a piece is looked for, in the mask's pixels, so a
// thin one, a ceiling light seen from above, can still be pressed.
const REACH_PX = 6

// The piece at a point of the picture, as shares of its width and height:
// the one under it, or else the nearest within reach.
export function pieceAt(meta: FlatMeta, cut: Cutouts, x: number, y: number): FlatPiece | undefined {
  const w = cut.paper.width
  const h = cut.paper.height
  const px = Math.floor(x * w)
  const py = Math.floor(y * h)
  let best = 0
  let bestD = Infinity
  for (let dy = -REACH_PX; dy <= REACH_PX; dy++)
    for (let dx = -REACH_PX; dx <= REACH_PX; dx++) {
      const qx = px + dx
      const qy = py + dy
      if (qx < 0 || qy < 0 || qx >= w || qy >= h) continue
      const n = cut.numbers[qy * w + qx]
      const d = dx * dx + dy * dy
      if (n && d < bestD && d <= REACH_PX * REACH_PX) {
        best = n
        bestD = d
      }
    }
  return best ? meta.pieces.find(p => p.n === best) : undefined
}
