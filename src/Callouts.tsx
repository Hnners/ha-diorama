import { formatAttribute, formatState } from '#/tiles/actions.ts'
import type { Anchors } from '#/scene/anchors.tsx'
import type { EntityState, HomeAssistant } from '#/types.ts'
import {
  faBolt,
  faCircleDot,
  faFan,
  faGauge,
  faLightbulb,
  faLock,
  faMusic,
  faPlug,
  faRobot,
  faTemperatureHalf,
  faVideo,
  faWindowMaximize,
  type IconDefinition,
} from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { useEffect, useRef, useState } from 'react'

// Labels round the edge of a room card, one for each device in the room,
// each joined to its device by a thin line: what it is and how it stands,
// like the callouts on a drawing. A label is pressed for the device's own
// dialog, as the device itself is.

// The label's width and the least height between two on one side, and how
// far it keeps from the card's edge, in pixels.
const LABEL_W = 150
const LABEL_GAP = 58
const EDGE = 10

const ICONS: Record<string, IconDefinition> = {
  light: faLightbulb,
  switch: faPlug,
  input_boolean: faPlug,
  fan: faFan,
  cover: faWindowMaximize,
  climate: faTemperatureHalf,
  water_heater: faTemperatureHalf,
  media_player: faMusic,
  camera: faVideo,
  vacuum: faRobot,
  lock: faLock,
  sensor: faGauge,
  binary_sensor: faCircleDot,
}

const on = (entity: EntityState) => (entity.state === 'on' ? 'ON' : entity.state === 'off' ? 'OFF' : entity.state)

// What a label says under the device's name: a line or two of what matters
// most for its kind.
export function calloutLines(hass: HomeAssistant, entity: EntityState | undefined): [string, string][] {
  if (!entity) return [['State', 'Unknown']]
  if (entity.state === 'unavailable') return [['State', 'Unavailable']]
  const a = entity.attributes
  switch (entity.entity_id.split('.')[0]) {
    case 'light': {
      const lines: [string, string][] = [['Power', on(entity)]]
      if (entity.state === 'on' && typeof a.brightness === 'number')
        lines.push(['Brightness', `${Math.round((a.brightness / 255) * 100)}%`])
      return lines
    }
    case 'fan': {
      const lines: [string, string][] = [['Power', on(entity)]]
      if (entity.state === 'on' && typeof a.percentage === 'number') lines.push(['Speed', `${a.percentage}%`])
      return lines
    }
    case 'switch':
    case 'input_boolean':
    case 'automation':
      return [['Power', on(entity)]]
    case 'cover':
      return typeof a.current_position === 'number'
        ? [['Position', `${a.current_position}%`]]
        : [['State', formatState(hass, entity)]]
    case 'climate': {
      const lines: [string, string][] = []
      if (a.current_temperature !== undefined) lines.push(['Now', formatAttribute(hass, entity, 'current_temperature')])
      if (a.temperature !== undefined) lines.push(['Set', formatAttribute(hass, entity, 'temperature')])
      return lines.length ? lines : [['State', formatState(hass, entity)]]
    }
    case 'media_player': {
      const title = typeof a.media_title === 'string' ? a.media_title : null
      return title && entity.state === 'playing' ? [['Playing', title]] : [['State', formatState(hass, entity)]]
    }
    default:
      return [['State', formatState(hass, entity)]]
  }
}

type Placed = { entity: string; anchor: { x: number; y: number }; left: boolean; top: number }

// Each label in a column on the side of the card its device is on, in the
// order of their devices from the top, pushed apart so none overlap and
// kept on the card.
function place(anchors: Anchors, width: number, height: number): Placed[] {
  const sides: Placed[][] = [[], []]
  for (const [entity, anchor] of Object.entries(anchors)) {
    const left = anchor.x < width / 2
    sides[left ? 0 : 1].push({ entity, anchor, left, top: anchor.y - LABEL_GAP / 2 })
  }
  for (const side of sides) {
    side.sort((p, q) => p.anchor.y - q.anchor.y)
    // Down the card, each at least a label below the last.
    let floor = EDGE
    for (const label of side) {
      label.top = Math.max(label.top, floor)
      floor = label.top + LABEL_GAP
    }
    // Then back up from the bottom, so the last is still on the card.
    let ceiling = height - EDGE - LABEL_GAP
    for (let i = side.length - 1; i >= 0; i--) {
      side[i].top = Math.min(side[i].top, ceiling)
      ceiling = side[i].top - LABEL_GAP
    }
  }
  return [...sides[0], ...sides[1]]
}

export default function Callouts({
  hass,
  anchors,
  names,
  host,
}: {
  hass: HomeAssistant
  anchors: Anchors
  // The name to show for each device, by its entity.
  names: Record<string, string>
  // What the card's dialogs are asked for from.
  host: () => HTMLElement | null
}) {
  const frame = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const el = frame.current
    if (!el) return
    const watch = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const placed = size.width ? place(anchors, size.width, size.height) : []
  const open = (entityId: string) =>
    host()?.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }))

  return (
    <div
      ref={frame}
      className="font-sims pointer-events-none absolute inset-0 overflow-hidden text-(--primary-text-color,#e1e1e1)"
    >
      <svg className="absolute inset-0 size-full" aria-hidden>
        {placed.map(({ entity, anchor, left, top }) => {
          const edge = left ? EDGE + LABEL_W : size.width - EDGE - LABEL_W
          const y = top + 16
          const bend = left ? edge + 14 : edge - 14
          return (
            <g key={entity} className="callout-line">
              <polyline
                points={`${anchor.x},${anchor.y} ${bend},${y} ${edge},${y}`}
                fill="none"
                stroke="currentColor"
                strokeWidth={1}
                opacity={0.75}
              />
              <circle cx={anchor.x} cy={anchor.y} r={2.5} fill="currentColor" />
            </g>
          )
        })}
      </svg>
      {placed.map(({ entity, left, top }) => {
        const state = hass.states[entity]
        const icon = ICONS[entity.split('.')[0]] ?? faBolt
        return (
          <button
            key={entity}
            type="button"
            onClick={() => open(entity)}
            className="callout-label pointer-events-auto absolute flex cursor-pointer items-start gap-2 rounded-lg border-0 bg-transparent p-1 text-left"
            style={{ top, width: LABEL_W, ...(left ? { left: EDGE } : { right: EDGE }) }}
          >
            <span className="callout-icon grid size-8 shrink-0 place-items-center rounded-full border border-current bg-(--card-background-color,#1c1c1c)/80 text-[13px]">
              <FontAwesomeIcon icon={icon} />
            </span>
            <span className="flex min-w-0 flex-col text-[11px] leading-tight">
              <span className="truncate text-[12px] font-semibold">{names[entity] ?? entity}</span>
              {calloutLines(hass, state).map(([label, value]) => (
                <span key={label} className="truncate opacity-85">
                  {label}: <b>{value}</b>
                </span>
              ))}
            </span>
          </button>
        )
      })}
    </div>
  )
}
