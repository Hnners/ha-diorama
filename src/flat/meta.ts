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
}

// Where a piece shows in one view: its middle and reach, as shares of the
// picture's width and height.
export type FlatSpot = { x: number; y: number; r: number }

// One of the room's eight views, see roomViews.ts: where each numbered
// piece shows in it, by its number, and where each device's label points.
export type FlatView = {
  at: Record<number, FlatSpot>
  anchors: Record<string, { x: number; y: number }>
}

export type FlatMeta = {
  width: number
  height: number
  room: string
  name: string
  pieces: FlatPiece[]
  // The eight views, in order, and the one the card opens on.
  views: FlatView[]
  start: number
}
