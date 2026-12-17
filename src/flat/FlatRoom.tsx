import ViewArrows from '#/ViewArrows.tsx'
import Callouts from '#/Callouts.tsx'
import { entityName } from '#/devices/catalog.ts'
import { FLAT_SCALE, type FlatMeta } from '#/flat/meta.ts'
import { cutOut, paint, pieceAt, pieceState, type Cutouts } from '#/flat/paint.ts'
import { aspectRatioCss } from '#/lib/aspect.ts'
import { clickAction } from '#/signals.ts'
import { EDGE_FADE_MASK } from '#/theme.ts'
import type { HomeAssistant } from '#/types.ts'
import { useEffect, useMemo, useRef, useState } from 'react'

// A room card drawn from its room's pictures rather than built in 3D: the
// ink laid over the paper, with each piece that is on filled with its color
// and each light glowing round it. A press on a piece does what it does in
// the 3D card, and a long one opens its dialog, as do the labels.

// How long a press is before it opens the dialog instead, how far it may
// wander and still count, and how long a guess at what a press did stands
// before the device must have said, in milliseconds and pixels.
const LONG_MS = 500
const WANDER_PX = 10
const GUESS_MS = 4000

type Props = {
  hass: HomeAssistant
  meta: FlatMeta
  // The ink picture's address.
  ink: string
  mask: ImageData
  // The view shown, of the room's eight, and how to turn to another.
  view: number
  onTurn: (view: number) => void
  // The card's own shape, when it has one; otherwise the picture's.
  aspect?: string
  callouts: boolean
  host: () => HTMLElement | null
}

export default function FlatRoom({ hass, meta, ink, mask, view, onTurn, aspect, callouts, host }: Props) {
  const seen = meta.views[view] ?? meta.views[0]
  const frame = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [guesses, setGuesses] = useState<ReadonlyMap<string, boolean>>(new Map())
  const cut = useMemo<Cutouts>(
    () =>
      cutOut(
        mask,
        meta.pieces.map(p => p.n),
      ),
    [mask, meta],
  )

  useEffect(() => {
    const el = frame.current
    if (!el) return
    const watch = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  // A guess gives way once the device says the same, and all go after a while.
  const guessed = useMemo(
    () =>
      new Map(
        [...guesses].filter(([entity, on]) => {
          const piece = meta.pieces.find(p => p.entity === entity)
          return !piece || pieceState(hass, piece).on !== on
        }),
      ),
    [guesses, hass, meta],
  )
  useEffect(() => {
    if (guesses.size === 0) return
    const timer = setTimeout(() => setGuesses(new Map()), GUESS_MS)
    return () => clearTimeout(timer)
  }, [guesses])

  // Painted again whenever anything it shows may have changed. The
  // connection changes with every state in the house, but painting is quick.
  useEffect(() => {
    if (canvas.current) paint(canvas.current, meta, seen, cut, hass, guessed)
  }, [hass, meta, seen, cut, guessed])

  // Where the picture sits in the card, kept whole and in the middle.
  const ratio = meta.width / meta.height
  const box = (() => {
    const { width, height } = size
    if (!width || !height) return { left: 0, top: 0, width: 0, height: 0 }
    const w = Math.min(width, height * ratio)
    const h = w / ratio
    return { left: (width - w) / 2, top: (height - h) / 2, width: w, height: h }
  })()

  const anchors = useMemo(() => {
    if (!callouts || !box.width) return {}
    return Object.fromEntries(
      Object.entries(seen.anchors).map(([entity, a]) => [
        entity,
        { x: box.left + a.x * box.width, y: box.top + a.y * box.height },
      ]),
    )
  }, [callouts, seen.anchors, box.left, box.top, box.width, box.height])

  // The card is the room already, so a name that starts with it goes
  // without: "Ceiling Light", not "Lounge Ceiling Light".
  const names = useMemo(() => {
    const room = meta.name.trim().toLowerCase()
    const out: Record<string, string> = {}
    for (const entity of Object.keys(seen.anchors)) {
      const name = entityName(hass, entity)
      out[entity] = room && name.toLowerCase().startsWith(`${room} `) ? name.slice(room.length + 1) : name
    }
    return out
  }, [hass, meta, seen])

  const open = (entityId: string) =>
    host()?.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }))

  const act = (entityId: string) => {
    const entity = hass.states[entityId]
    const action = clickAction(entityId, entity?.state, entity?.attributes)
    if (!action) return open(entityId)
    const piece = meta.pieces.find(p => p.entity === entityId)
    if (piece && (action.service === 'toggle' || action.service.startsWith('turn_'))) {
      const now = guessed.get(entityId) ?? pieceState(hass, piece).on
      setGuesses(new Map(guesses).set(entityId, !now))
    }
    hass.callService(action.domain, action.service, { entity_id: entityId }, undefined, false).catch(() => {})
  }

  const down = useRef<{ x: number; y: number; at: number } | null>(null)
  const pieceUnder = (e: React.PointerEvent) => {
    const rect = frame.current!.getBoundingClientRect()
    return pieceAt(
      meta,
      cut,
      (e.clientX - rect.left - box.left) / box.width,
      (e.clientY - rect.top - box.top) / box.height,
    )
  }

  return (
    <div
      ref={frame}
      className="relative w-full overflow-hidden select-none"
      style={{ aspectRatio: aspect ? aspectRatioCss(aspect) : `${meta.width} / ${meta.height}` }}
      onPointerDown={e => {
        down.current = { x: e.clientX, y: e.clientY, at: e.timeStamp }
      }}
      onPointerUp={e => {
        const start = down.current
        down.current = null
        if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > WANDER_PX) return
        const entity = pieceUnder(e)?.entity
        if (!entity) return
        if (e.timeStamp - start.at > LONG_MS) open(entity)
        else act(entity)
      }}
      onPointerMove={e => {
        if (e.pointerType !== 'mouse') return
        frame.current!.style.cursor = pieceUnder(e)?.entity ? 'pointer' : ''
      }}
      onContextMenu={e => {
        const entity = pieceUnder(e as unknown as React.PointerEvent)?.entity
        if (!entity) return
        e.preventDefault()
        open(entity)
      }}
    >
      <div
        className="absolute"
        style={{
          left: box.left,
          top: box.top,
          width: box.width,
          height: box.height,
          mask: EDGE_FADE_MASK,
          WebkitMask: EDGE_FADE_MASK,
        }}
      >
        <canvas
          ref={canvas}
          width={Math.round(meta.width * FLAT_SCALE)}
          height={Math.round(meta.height * FLAT_SCALE)}
          className="absolute inset-0 size-full"
        />
        <img src={ink} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full" />
      </div>
      {callouts && <Callouts hass={hass} anchors={anchors} names={names} host={host} />}
      <ViewArrows view={view} onTurn={onTurn} />
    </div>
  )
}
