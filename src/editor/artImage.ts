// The longest side a picture on wall art is kept at, in pixels. A picture
// on a wall never fills more than a few hundred pixels of the screen, so
// more would only cost memory on the graphics card and space in the house.
const LONGEST_PX = 512

// A photo shrunk to its longest side and turned as the camera held it, as a
// WebP data URL, or a JPEG where the browser cannot make WebP, with the
// shape of it, width over height.
export async function artImage(file: File): Promise<{ image: string; aspect: number }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, LONGEST_PX / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const g = canvas.getContext('2d')
  if (!g) throw new Error('No 2D canvas')
  g.imageSmoothingQuality = 'high'
  g.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  let image = canvas.toDataURL('image/webp', 0.82)
  // A browser that cannot write WebP hands back a PNG, far bigger.
  if (!image.startsWith('data:image/webp')) image = canvas.toDataURL('image/jpeg', 0.85)
  return { image, aspect: width / height }
}
