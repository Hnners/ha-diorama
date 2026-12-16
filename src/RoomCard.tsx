import Card from '#/Card.tsx'
import { keepHass, watchHouse, type HouseState } from '#/lib/appHouse.ts'
import { keepPoster, readPoster } from '#/lib/posters.ts'
import { EDGE_FADE_MASK } from '#/theme.ts'
import type { CardConfig, HomeAssistant, RoomConfig } from '#/types.ts'
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'

// What a room card is written as on a dashboard: the room, by its id or its
// name, and optionally the card's shape.
export type RoomCardConfig = {
  type: string
  room?: string
  aspect_ratio?: string
  // A label for each device in the room, joined to it by a line. On unless
  // false.
  callouts?: boolean
  // How the room is drawn: shaded as in the app, or as a line drawing.
  style?: 'shaded' | 'drawing'
}

// The key a card keeps its picture under: the room, or the whole house, with
// its shape and style.
export function posterKey(config: { room?: string; aspect_ratio?: string; style?: string }, whole = false) {
  return `${whole ? '*house' : (config.room ?? '')}|${config.aspect_ratio ?? ''}${config.style === 'drawing' ? '|drawing' : ''}`
}

// The room a card names: by its id, or by its name in any case.
export function roomNamed(house: CardConfig, asked: string | undefined): RoomConfig | undefined {
  if (!asked) return undefined
  const rooms = house.rooms ?? []
  const lower = asked.trim().toLowerCase()
  return rooms.find(r => r.id === asked) ?? rooms.find(r => (r.name ?? '').trim().toLowerCase() === lower)
}

// How long the picture takes to give way to the live view, in milliseconds.
const POSTER_FADE_MS = 500
// The live view shows by now whatever happens, in milliseconds after it
// starts: a picture must never stand in for it for good.
const SHOW_BY_MS = 15_000
// The picture is masked at its edges as the live view is, so the two match.
const masked: CSSProperties = { mask: EDGE_FADE_MASK, WebkitMask: EDGE_FADE_MASK }

// The picture of the room as it last came in, shown the moment the card
// opens and while the 3D view is built behind it, then faded out once that
// is in. A fresh picture is kept every time the view comes in. Returns the
// picture's address, whether the view is in, and what to tell when it is.
function usePoster(key: string) {
  const [poster, setPoster] = useState<string | null>(null)
  const [live, setLive] = useState(false)
  const [gone, setGone] = useState(false)
  useEffect(() => {
    let url: string | null = null
    let left = false
    void readPoster(key).then(picture => {
      if (left || !picture) return
      url = URL.createObjectURL(picture)
      setPoster(url)
    })
    return () => {
      left = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [key])
  // Once faded, the picture leaves the page.
  useEffect(() => {
    if (!live) return
    const timer = setTimeout(() => setGone(true), POSTER_FADE_MS + 100)
    return () => clearTimeout(timer)
  }, [live])
  const onSnapshot = useCallback((picture: Blob) => void keepPoster(key, picture), [key])
  const onReady = useCallback(() => setLive(true), [])
  return { poster: gone ? null : poster, live, onSnapshot, onReady }
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <ha-card>
      <div className="font-sims flex min-h-40 flex-col items-center justify-center gap-1 p-4 text-center">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs opacity-70">{text}</p>
      </div>
    </ha-card>
  )
}

// One room of the house the S.I.M.S. app keeps, on a dashboard of its own:
// seen from the view saved for it in the editor, with a camera that stays
// put, and every device in it shown as it is and pressed as in the app.
// `prepare` puts a saved house into the shape the card draws. With `whole`,
// it is the house card instead: the whole house as the app shows it, turned
// and zoomed as there, without the editor.
export default function RoomCard({
  hass,
  config,
  prepare,
  whole = false,
}: {
  hass: HomeAssistant | null
  config: RoomCardConfig
  prepare: (house: CardConfig) => CardConfig
  whole?: boolean
}) {
  const [{ house, error }, setState] = useState<HouseState>({ house: null, error: null })
  const { poster, live, onSnapshot, onReady } = usePoster(posterKey(config, whole))
  // The whole house comes for an empty room.
  const asked = whole ? '' : (config.room ?? '')
  const ready = !!hass
  useEffect(() => {
    if (!ready || !hass) return
    return watchHouse(hass, asked, setState)
    // Started once a connection is there, and again for another room;
    // newer connections are kept below.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, asked])
  if (hass) keepHass(hass)

  const shown = useMemo(() => {
    if (!house) return null
    try {
      return prepare(house)
    } catch {
      return null
    }
  }, [house, prepare])
  const room = shown && !whole ? roomNamed(shown, config.room) : undefined
  const drawn = useMemo(() => {
    if (!shown) return null
    if (whole)
      return {
        ...shown,
        drawing: config.style === 'drawing',
        ...(config.aspect_ratio && { aspect_ratio: config.aspect_ratio, aspect_ratio_mobile: config.aspect_ratio }),
      } as CardConfig
    if (!room) return null
    // The house's own shape and side panel are for the app's page. The room
    // card has its own shape, and the room alone.
    const { aspect_ratio: _, aspect_ratio_mobile: __, side_panel: ___, ...rest } = shown
    return {
      ...rest,
      fixed_room: room.id,
      callouts: config.callouts !== false,
      drawing: config.style === 'drawing',
      ...(config.aspect_ratio && { aspect_ratio: config.aspect_ratio, aspect_ratio_mobile: config.aspect_ratio }),
    } as CardConfig
  }, [shown, room, whole, config.aspect_ratio, config.callouts, config.style])

  // Once the live view has started, it shows by a deadline whatever else
  // happens.
  const started = !!drawn
  useEffect(() => {
    if (!started || live) return
    const timer = setTimeout(onReady, SHOW_BY_MS)
    return () => clearTimeout(timer)
  }, [started, live, onReady])

  // Before anything else is ready, the picture from last time stands in.
  const still = poster && <img src={poster} alt="" className="block w-full" style={masked} />
  if (!hass || (!house && !error)) return still || <Message title="S.I.M.S." text="Loading the house…" />
  if (error && !house) return <Message title="Could not reach the S.I.M.S. app" text={`Is it running? ${error}`} />
  if (!shown) return <Message title="The house could not be read" text="Open the S.I.M.S. app to check it." />
  if (!drawn)
    return (
      <Message
        title="No such room"
        text={config.room ? `The house has no room called “${config.room}”.` : 'Choose a room in the card’s settings.'}
      />
    )
  // The live view stays hidden until it has fully come in, so the room is
  // never seen half built, then takes over from the picture, or from a note
  // the first time, when there is no picture yet.
  return (
    <div className="relative">
      <div
        className="transition-opacity ease-out"
        style={{ opacity: live ? 1 : 0, transitionDuration: `${POSTER_FADE_MS}ms` }}
      >
        <Card hass={hass} config={drawn} onSnapshot={onSnapshot} onReady={onReady} />
      </div>
      {!live && !poster && (
        <p className="font-sims pointer-events-none absolute inset-0 m-0 grid place-items-center text-xs opacity-70">
          {whole ? 'Loading the house…' : 'Loading the room…'}
        </p>
      )}
      {poster && (
        <img
          src={poster}
          alt=""
          aria-hidden
          className="pointer-events-none absolute inset-0 size-full object-cover transition-opacity ease-out"
          style={{ ...masked, opacity: live ? 0 : 1, transitionDuration: `${POSTER_FADE_MS}ms` }}
        />
      )}
    </div>
  )
}
