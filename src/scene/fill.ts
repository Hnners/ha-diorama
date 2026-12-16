// What a piece that is on is filled with in a line drawing, behind its
// hatching. Kept free of three.js and React, so the pre-drawn room card can
// work it out the same way.

// The key of a piece's userData that carries its fill, as a three.js Color.
export const FILL_MARK = 'drawingFill'

// The fill a piece takes when nothing is set: a light's own color for a
// light, and none for anything else.
export function fillSetting(setting: string | undefined, isLight: boolean): string {
  return setting ?? (isLight ? 'light' : 'none')
}

// The fill of a piece, as a CSS color, or null when it has none: when it is
// off, or set to none. `lit` is the color a light is lit in, 0 to 1 each.
export function fillOf(
  setting: string | undefined,
  isLight: boolean,
  on: boolean,
  lit: readonly [number, number, number] | undefined,
): string | null {
  if (!on) return null
  const chosen = fillSetting(setting, isLight)
  if (chosen === 'none') return null
  if (chosen !== 'light') return chosen
  if (!lit) return null
  // The tint at its brightest, so a dim light still reads as its color.
  const top = Math.max(lit[0], lit[1], lit[2], 1e-3)
  const hex = (v: number) =>
    Math.round(Math.min(Math.max(v / top, 0), 1) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${hex(lit[0])}${hex(lit[1])}${hex(lit[2])}`
}
