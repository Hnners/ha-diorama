import { BufferAttribute, type BufferGeometry, SRGBColorSpace, Texture } from 'three'

// The pictures on wall art, one texture each however many pieces show the
// same one, made straight away so a frame never waits for it. Its pixels
// arrive a moment later, with the shape of the picture.
type Art = { texture: Texture; aspect: number | null; waiting: Set<() => void> }
const pictures = new Map<string, Art>()

export function artPicture(image: string): Art {
  let art = pictures.get(image)
  if (art) return art
  const img = new Image()
  const texture = new Texture(img)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  art = { texture, aspect: null, waiting: new Set() }
  const made = art
  img.onload = () => {
    texture.needsUpdate = true
    made.aspect = img.naturalWidth / Math.max(1, img.naturalHeight)
    for (const done of made.waiting) done()
    made.waiting.clear()
  }
  img.src = image
  pictures.set(image, art)
  return art
}

// Lays a picture of the given shape over a flat panel of another, filling it
// and cropping what is left over evenly off both sides or top and bottom.
export function coverPicture(geometry: BufferGeometry, panel: number, picture: number) {
  const uv = geometry.getAttribute('uv') as BufferAttribute
  // The share of the picture the panel shows across and up.
  const across = picture > panel ? panel / picture : 1
  const up = picture > panel ? 1 : picture / panel
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * across, 0.5 + (uv.getY(i) - 0.5) * up)
  }
  uv.needsUpdate = true
}
