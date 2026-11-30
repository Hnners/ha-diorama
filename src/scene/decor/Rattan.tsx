import { colorValue, decorationVariant, materialValue, paramValue, type DecorationKind } from '#/decoration/catalog.ts'
import { Material, Slab } from '#/scene/decor/parts.tsx'
import type { ItemState } from '#/scene/decor/state.ts'
import { weaveOver, wickerMaterial, wovenBoxes, type Woven } from '#/scene/decor/wicker.ts'
import type { DecorationConfig } from '#/types.ts'
import { useEffect, useMemo, type ReactNode } from 'react'
import { CatmullRomCurve3, LatheGeometry, TubeGeometry, Vector2, Vector3, type BufferGeometry } from 'three'

type Props = { kind: DecorationKind; item: DecorationConfig; state: ItemState | null }

type Look = {
  p: (id: string) => number
  c: (slot: string) => string
  M: (slot: string) => ReactNode
  style: string
}

// Rattan garden furniture: an armchair and a sofa with deep cushions, a
// woven cube that serves as a table or a footstool, and an egg chair hung
// from its stand. The weave is one texture every piece shares, and each
// piece's woven frame is one mesh.
export default function RattanModel({ kind, item }: Props) {
  const p = (id: string) => paramValue(kind, item.params, id, item.variant)
  const c = (slot: string) => colorValue(kind, item.colors, slot, item.variant)
  const m = (slot: string) => materialValue(kind, slot, item.variant)
  const look: Look = {
    p,
    c,
    M: (slot: string) => <Material color={c(slot)} material={m(slot)} />,
    style: decorationVariant(kind, item.variant)?.id ?? '',
  }
  switch (kind.id) {
    case 'rattan_armchair':
    case 'rattan_sofa':
      return <RattanSofa {...look} />
    case 'rattan_cube':
      return <RattanCube {...look} />
    case 'egg_chair':
      return <EggChair {...look} />
    default:
      return null
  }
}

// A geometry made from the piece's sizes, thrown away when they change.
function useGeometry(make: () => BufferGeometry, deps: unknown[]) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const geometry = useMemo(make, deps)
  useEffect(() => () => geometry.dispose(), [geometry])
  return geometry
}

// The woven frame of a piece, one mesh in the shared woven material.
function Woven({ parts, color }: { parts: Woven[]; color: string }) {
  const key = parts.map(x => [...x.size, ...x.at].map(n => n.toFixed(3)).join(',')).join(';')
  const geometry = useGeometry(() => wovenBoxes(parts), [key])
  return <mesh geometry={geometry} material={wickerMaterial(color)} castShadow receiveShadow dispose={null} />
}

// The height of the woven base under the seat cushions, and how thick
// those are, in meters.
const BASE_M = 0.33
const SEAT_CUSHION_M = 0.11

// A rattan armchair or sofa, after the deep-seated sets sold for gardens: a
// woven base, square arms and a straight back, one seat cushion and one back
// cushion for each seat. `height` is the top of the back. One seat for every
// 70 cm or so between the arms.
function RattanSofa({ p, c, M }: Look) {
  const w = p('width')
  const d = p('depth')
  const h = p('height')
  const arm = Math.min(0.13, w * 0.16)
  const back = Math.min(0.13, d * 0.18)
  const armH = Math.min(h - 0.08, BASE_M + 0.31)
  const inner = w - arm * 2
  const seats = Math.max(1, Math.round(inner / 0.66))
  const seatW = inner / seats
  const seatD = d - back
  const parts: Woven[] = [
    { size: [inner, BASE_M, seatD], at: [0, BASE_M / 2, back / 2] },
    { size: [arm, armH, d], at: [-(w - arm) / 2, armH / 2, 0] },
    { size: [arm, armH, d], at: [(w - arm) / 2, armH / 2, 0] },
    { size: [w, h, back], at: [0, h / 2, -(d - back) / 2] },
  ]
  // The back cushions lean back against the frame, from the seat up.
  const backCushion = Math.min(0.48, h - BASE_M - SEAT_CUSHION_M + 0.02)
  return (
    <group>
      <Woven parts={parts} color={c('wicker')} />
      {Array.from({ length: seats }, (_, i) => {
        const x = -inner / 2 + seatW * (i + 0.5)
        return (
          <group key={i}>
            <Slab
              size={[seatW - 0.012, SEAT_CUSHION_M, seatD - 0.02]}
              radius={0.04}
              bevel={0.03}
              position={[x, BASE_M, back / 2]}
            >
              {M('cushions')}
            </Slab>
            <group position={[x, BASE_M + SEAT_CUSHION_M - 0.02, -d / 2 + back + 0.07]} rotation={[-0.16, 0, 0]}>
              <Slab size={[seatW - 0.03, backCushion, 0.14]} radius={0.05} bevel={0.04}>
                {M('cushions')}
              </Slab>
            </group>
          </group>
        )
      })}
    </group>
  )
}

// A woven cube, after the footstools that slide under a rattan dining set:
// with a glass top as a side or coffee table, woven all over, or with a
// cushion on top as a footstool.
function RattanCube({ p, c, M, style }: Look) {
  const w = p('width')
  const d = p('depth')
  const h = p('height')
  const top = style === 'cushion' ? 0.1 : style === 'glass' ? 0.012 : 0
  const parts: Woven[] = [{ size: [w, h - top, d], at: [0, (h - top) / 2, 0] }]
  return (
    <group>
      <Woven parts={parts} color={c('wicker')} />
      {style === 'glass' && (
        <Slab size={[w - 0.02, top, d - 0.02]} radius={0.01} bevel={0.003} position={[0, h - top, 0]}>
          {M('top')}
        </Slab>
      )}
      {style === 'cushion' && (
        <Slab size={[w - 0.01, top, d - 0.01]} radius={0.04} bevel={0.03} position={[0, h - top, 0]}>
          {M('top')}
        </Slab>
      )}
    </group>
  )
}

// A hanging egg chair: a woven pod open at the front, with a round cushion
// in it, hung by a short chain from a steel stand that rises behind it and
// arches over, on a round base. `width` is across the pod and `height` the
// top of the stand.
function EggChair({ p, c, M }: Look) {
  const w = p('width')
  const h = p('height')
  const radius = w / 2
  const podH = Math.min(1.15, h * 0.58)
  const podY = Math.max(0.3, h - podH - 0.32)
  // The pod stands forward of the stand's post, clear of it.
  const podZ = radius * 0.4
  const post = -radius * 0.75
  // How much of the pod's round the opening takes, at the front.
  const open = 2.3
  const pod = useGeometry(() => {
    const points: Vector2[] = []
    const rounds = 18
    for (let i = 0; i <= rounds; i++) {
      const t = i / rounds
      // An egg: two half ellipses meeting a little below the middle, so it
      // is fullest there and rounded at both ends, the top a little taller.
      const waist = 0.45
      const k = t < waist ? (waist - t) / waist : (t - waist) / (1 - waist)
      const r = radius * Math.sqrt(Math.max(0, 1 - k * k))
      points.push(new Vector2(Math.max(r, 0.02), t * podH))
    }
    const lathe = new LatheGeometry(points, 36, open / 2, Math.PI * 2 - open)
    return weaveOver(lathe, Math.PI * w, podH)
  }, [radius, podH, w])
  const stand = useGeometry(() => {
    const curve = new CatmullRomCurve3([
      new Vector3(0, 0.03, post),
      new Vector3(0, h * 0.55, post - 0.03),
      new Vector3(0, h * 0.92, post + 0.02),
      new Vector3(0, h, (post + podZ) / 2),
      new Vector3(0, h - 0.04, podZ),
    ])
    return new TubeGeometry(curve, 40, 0.022, 10, false)
  }, [h, post, podZ])
  const chain = h - 0.04 - (podY + podH)
  return (
    <group>
      {/* The base, a low round plate under the post. */}
      <mesh position={[0, 0.015, (post + podZ) / 2]} castShadow receiveShadow>
        <cylinderGeometry args={[radius * 0.95, radius, 0.03, 32]} />
        {M('frame')}
      </mesh>
      <mesh geometry={stand} castShadow>
        {M('frame')}
      </mesh>
      {chain > 0.01 && (
        <mesh position={[0, podY + podH + chain / 2, podZ]}>
          <cylinderGeometry args={[0.008, 0.008, chain, 6]} />
          {M('frame')}
        </mesh>
      )}
      <mesh
        geometry={pod}
        position={[0, podY, podZ]}
        material={wickerMaterial(c('wicker'), true)}
        castShadow
        dispose={null}
      />
      {/* The seat cushion, a fat round pad in the bottom of the pod. */}
      <mesh position={[0, podY + podH * 0.3, podZ - radius * 0.05]} scale={[1, 0.32, 1]} castShadow>
        <sphereGeometry args={[radius * 0.78, 24, 16]} />
        {M('cushions')}
      </mesh>
    </group>
  )
}
