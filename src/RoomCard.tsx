import Card from '#/Card.tsx'
import { keepHass, watchHouse, type HouseState } from '#/lib/appHouse.ts'
import type { CardConfig, HomeAssistant, RoomConfig } from '#/types.ts'
import { useEffect, useMemo, useState } from 'react'

// What a room card is written as on a dashboard: the room, by its id or its
// name, and optionally the card's shape.
export type RoomCardConfig = {
  type: string
  room?: string
  aspect_ratio?: string
}

// The room a card names: by its id, or by its name in any case.
export function roomNamed(house: CardConfig, asked: string | undefined): RoomConfig | undefined {
  if (!asked) return undefined
  const rooms = house.rooms ?? []
  const lower = asked.trim().toLowerCase()
  return rooms.find(r => r.id === asked) ?? rooms.find(r => (r.name ?? '').trim().toLowerCase() === lower)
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
// `prepare` puts a saved house into the shape the card draws.
export default function RoomCard({
  hass,
  config,
  prepare,
}: {
  hass: HomeAssistant | null
  config: RoomCardConfig
  prepare: (house: CardConfig) => CardConfig
}) {
  const [{ house, error }, setState] = useState<HouseState>({ house: null, error: null })
  const ready = !!hass
  useEffect(() => {
    if (!ready || !hass) return
    return watchHouse(hass, setState)
    // Started once a connection is there; newer ones are kept below.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])
  if (hass) keepHass(hass)

  const shown = useMemo(() => {
    if (!house) return null
    try {
      return prepare(house)
    } catch {
      return null
    }
  }, [house, prepare])
  const room = shown ? roomNamed(shown, config.room) : undefined
  const drawn = useMemo(() => {
    if (!shown || !room) return null
    // The house's own shape and side panel are for the app's page. The room
    // card has its own shape, and the room alone.
    const { aspect_ratio: _, aspect_ratio_mobile: __, side_panel: ___, ...rest } = shown
    return {
      ...rest,
      fixed_room: room.id,
      ...(config.aspect_ratio && { aspect_ratio: config.aspect_ratio, aspect_ratio_mobile: config.aspect_ratio }),
    } as CardConfig
  }, [shown, room, config.aspect_ratio])

  if (!hass || (!house && !error)) return <Message title="S.I.M.S." text="Loading the house…" />
  if (error && !house) return <Message title="Could not reach the S.I.M.S. app" text={`Is it running? ${error}`} />
  if (!shown) return <Message title="The house could not be read" text="Open the S.I.M.S. app to check it." />
  if (!room || !drawn)
    return (
      <Message
        title="No such room"
        text={config.room ? `The house has no room called “${config.room}”.` : 'Choose a room in the card’s settings.'}
      />
    )
  return <Card hass={hass} config={drawn} />
}
