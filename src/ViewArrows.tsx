import { faChevronLeft, faChevronRight } from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { ROOM_VIEW_COUNT, VIEW_NAMES } from '#/lib/roomViews.ts'

// The arrows along the bottom of a room card that turn it to the next of
// the room's eight views, a eighth of a turn round, with the way it looks.
// Shared by the 3D room card and the pre-drawn one.
export default function ViewArrows({ view, onTurn }: { view: number; onTurn: (view: number) => void }) {
  const turn = (by: number) => onTurn((((view + by) % ROOM_VIEW_COUNT) + ROOM_VIEW_COUNT) % ROOM_VIEW_COUNT)
  const button =
    'grid size-9 cursor-pointer place-items-center rounded-full border-none bg-black/35 p-0 text-white/85 backdrop-blur-sm transition [-webkit-tap-highlight-color:transparent] active:scale-90 hover:bg-black/55'
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-2.5 z-10 flex items-center justify-center gap-2">
      <button
        type="button"
        className={`pointer-events-auto ${button}`}
        aria-label="Turn to the view on the left"
        title="Turn left"
        onClick={e => {
          e.stopPropagation()
          turn(-1)
        }}
        onPointerUp={e => e.stopPropagation()}
      >
        <FontAwesomeIcon icon={faChevronLeft} />
      </button>
      <span className="w-36 shrink-0 truncate rounded-full bg-black/35 px-3 py-1 text-center text-xs text-white/85 backdrop-blur-sm">
        Looking {VIEW_NAMES[view].toLowerCase()}
      </span>
      <button
        type="button"
        className={`pointer-events-auto ${button}`}
        aria-label="Turn to the view on the right"
        title="Turn right"
        onClick={e => {
          e.stopPropagation()
          turn(1)
        }}
        onPointerUp={e => e.stopPropagation()}
      >
        <FontAwesomeIcon icon={faChevronRight} />
      </button>
    </div>
  )
}
