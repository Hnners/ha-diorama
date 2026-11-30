import { artPicture, coverPicture } from '#/scene/decor/art.ts'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { PlaneGeometry } from 'three'

type Paint = (slot: string, both?: boolean) => ReactNode

// The picture itself: the photo, filling the panel and cropped evenly to
// its shape, or a plain abstract in the art, accent and land colors with none.
// A photo is one mesh in a material of its own, so it is one draw call; the
// abstract is plain paint, which merges into the room with the frame.
function Picture({ w, h, image, paint }: { w: number; h: number; image?: string; paint: Paint }) {
  const art = image ? artPicture(image) : null
  // Drawn again once the picture's pixels, and so its shape, have arrived.
  const [, arrived] = useState(0)
  const aspect = art?.aspect ?? null
  useEffect(() => {
    if (!art || art.aspect !== null) return
    const done = () => arrived(n => n + 1)
    art.waiting.add(done)
    return () => void art.waiting.delete(done)
  }, [art])
  const geometry = useMemo(() => {
    const g = new PlaneGeometry(w, h)
    if (aspect) coverPicture(g, w / h, aspect)
    return g
  }, [w, h, aspect])
  useEffect(() => () => geometry.dispose(), [geometry])

  if (art)
    return (
      <mesh geometry={geometry} receiveShadow>
        <meshStandardMaterial map={art.texture} roughness={0.8} />
      </mesh>
    )
  // A sun low over a band of land: enough to read as a picture from across
  // the room, in colors the panel lets you change.
  const r = Math.min(w, h) * 0.22
  return (
    <group>
      <mesh receiveShadow>
        <planeGeometry args={[w, h]} />
        {paint('art')}
      </mesh>
      <mesh position={[w * 0.12, h * 0.1, 0.0008]}>
        <circleGeometry args={[r, 32]} />
        {paint('accent')}
      </mesh>
      <mesh position={[0, -h * 0.3, 0.0012]}>
        <planeGeometry args={[w, h * 0.16]} />
        {paint('land')}
      </mesh>
    </group>
  )
}

// A picture on the wall, `w` wide and `h` high from its outer edges, facing
// out of the wall along +z from its middle. The frame's style sets how deep
// it stands and how wide its moulding is: slim black, oak, white and gilt
// gold frames, a canvas on its stretcher with its edges wrapped, or a bare
// print on thin board.
export default function WallArt({
  style,
  w,
  h,
  image,
  paint,
}: {
  style: string
  w: number
  h: number
  image?: string
  paint: Paint
}) {
  if (style === 'canvas' || style === 'bare') {
    const deep = style === 'canvas' ? 0.035 : 0.004
    return (
      <group>
        <mesh position={[0, 0, deep / 2]} castShadow={style === 'canvas'}>
          <boxGeometry args={[w, h, deep]} />
          {paint('frame')}
        </mesh>
        <group position={[0, 0, deep + 0.0005]}>
          <Picture w={w} h={h} image={image} paint={paint} />
        </group>
      </group>
    )
  }
  const gold = style === 'gold'
  // A gilt frame has a wider, deeper moulding with a raised lip inside it.
  const bar = Math.min(gold ? 0.06 : 0.03, Math.min(w, h) * (gold ? 0.13 : 0.08))
  const deep = gold ? 0.042 : 0.026
  const iw = w - bar * 2
  const ih = h - bar * 2
  const sides = (width: number, height: number, b: number, d: number, z: number) =>
    [-1, 1].map(k => (
      <group key={k}>
        <mesh position={[0, (k * (height - b)) / 2, z + d / 2]} castShadow>
          <boxGeometry args={[width, b, d]} />
          {paint('frame')}
        </mesh>
        <mesh position={[(k * (width - b)) / 2, 0, z + d / 2]} castShadow>
          <boxGeometry args={[b, height - b * 2, d]} />
          {paint('frame')}
        </mesh>
      </group>
    ))
  return (
    <group>
      {sides(w, h, bar, deep, 0)}
      {/* The lip: a narrow step round the inside, standing proud of the
          moulding, that catches the light as gilding does. */}
      {gold && sides(iw + bar * 0.5, ih + bar * 0.5, bar * 0.35, deep + 0.008, 0)}
      {/* The backing board, so the picture never shows the wall through. */}
      <mesh position={[0, 0, 0.003]}>
        <boxGeometry args={[iw, ih, 0.006]} />
        {paint('frame')}
      </mesh>
      <group position={[0, 0, 0.0065]}>
        <Picture w={iw} h={ih} image={image} paint={paint} />
      </group>
    </group>
  )
}
