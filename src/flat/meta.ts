import type { RestState } from '#/types.ts'

// What the pre-drawn room card knows of its room beside its two pictures,
// written by the app's page when it draws them, see src/prerender.

// The size the pictures are drawn at, in the card's own pixels, and how many
// of the screen's the ink has to each.
export const FLAT_WIDTH = 960
export const FLAT_HEIGHT = 540
export const FLAT_SCALE = 2

export type FlatPiece = {
  // Its number in the mask picture's red.
  n: number
  id: string
  // The device behind it, if there is one.
  entity?: string
  // Its fill setting, see fill.ts, and whether it is a light.
  fill?: string
  light: boolean
  // The color a light glows in when its device gives none.
  color: string
  // How it stands with no device behind it.
  rest?: RestState
  // Its middle and reach, as shares of the picture's width and height.
  x: number
  y: number
  r: number
}

export type FlatMeta = {
  width: number
  height: number
  room: string
  name: string
  pieces: FlatPiece[]
  // Where each device's label points, as shares of the picture.
  anchors: Record<string, { x: number; y: number }>
}
