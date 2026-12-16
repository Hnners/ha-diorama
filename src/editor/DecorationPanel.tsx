import {
  adjustedCount,
  behaviour,
  countValue,
  cycleLength,
  DECORATION_KINDS,
  decorationKind,
  decorationVariant,
  invertible,
  itemLevels,
  kindColors,
  paramValue,
  preferredDomains,
  styleParams,
  withoutStyleDefaults,
  type DecorationKind,
} from '#/decoration/catalog.ts'
import ColorWell from '#/editor/ColorWell.tsx'
import { fillSetting } from '#/scene/fill.ts'
import { WIDEST_SPACING } from '#/scene/hatch.ts'
import { levelsAt, topsFor } from '#/decoration/surfaces.ts'
import { isModelKind, MODEL_FAMILY, modelIdOf, modelKind, modelKindId, modelKinds } from '#/decoration/models.ts'
import { importFiles, importLink } from '#/editor/importModel.ts'
import ModelSettings from '#/editor/ModelSettings.tsx'
import { entityName, placeableEntities } from '#/devices/catalog.ts'
import { onOffEntities } from '#/scene/shownWhen.ts'
import ModelPreview from '#/editor/ModelPreview.tsx'
import TrySection from '#/editor/TrySection.tsx'
import { canTry, initialTry, type TryState, type TryStates } from '#/editor/tryState.ts'
import { PreviewHandle, ResetButton, SelectedHeader, Signals, Slider, Sticky, Switch } from '#/editor/panel.tsx'
import { snapToWall } from '#/editor/walls.ts'
import { Select } from '#/components/ui/select.tsx'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '#/components/ui/alert-dialog.tsx'
import { cn } from '#/lib/utils.ts'
import { deviceSignals, levelChannels } from '#/signals.ts'
import { EDITOR_BOUND_COLOR, EDITOR_TINT_COLOR, LIGHT_GLOW_COLOR, ROOM_COLORS } from '#/theme.ts'
import { artImage } from '#/editor/artImage.ts'
import { deleteButton, field, group, groupTitle, iconButton, note, plainButton, row } from '#/editor/look.ts'
import type { DecorationConfig, DeviceConfig, Hatching, HomeAssistant, ModelConfig, RoomConfig } from '#/types.ts'
import { decorationIcon, FAMILY_LABELS } from '#/decoration/icons.ts'
import {
  faArrowsRotate,
  faChevronDown,
  faChevronUp,
  faFileImport,
  faLink,
  faMagnifyingGlass,
  faMinus,
  faPen,
  faPlus,
  faTrash,
  faXmark,
} from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { useRef, useState } from 'react'

type Props = {
  hass: HomeAssistant | null
  rooms: RoomConfig[]
  devices: DeviceConfig[]
  decorations: DecorationConfig[]
  // The models imported into the catalog, by id.
  models: Record<string, ModelConfig> | undefined
  selected: string | null
  onAdd: (kind: DecorationKind) => void
  onImportModel: (id: string, model: ModelConfig) => void
  onUpdateModel: (id: string, patch: Partial<ModelConfig>) => void
  onRemoveModel: (id: string) => void
  onUpdate: (id: string, patch: Partial<DecorationConfig>) => void
  onRemove: (id: string) => void
  onBind: (id: string, entityId: string | null) => void
  onDeviceLevels: (entityId: string, levels: Record<string, string>) => void
  onStandOn: (id: string, level: { on: string | null; floor: boolean }) => void
  // Moves a piece onto a top in its room, wherever it is now.
  onPutOn: (id: string, supportId: string) => void
  // The top whose name the pointer is over, or null once it leaves.
  onPointTop: (id: string | null) => void
  onSelect: (id: string | null) => void
  // States tried on pieces with no device, only while editing.
  tries: TryStates
  // Where trying a piece starts: its device as the home was, or off.
  tryStart: (id: string, kind: DecorationKind) => TryState
  onTry: (id: string, state: TryState | null) => void
}

const accent = EDITOR_TINT_COLOR

// The hatchings to pick from, by how many directions of line they have.
const HATCH_LINES = ['None', 'Upright', 'Upright and diagonal', 'Crosshatch', 'Crosshatch and upright']
const DEFAULT_SPACING = 5
// The fill a piece is given when a color of its own is first chosen.
const DEFAULT_FILL = '#ffd27a'

// A saved map without one of its keys, or nothing once it is empty, so a
// setting put back to its default leaves no trace in the card's config.
function without(values: Record<string, string>, key: string): Record<string, string> | undefined
function without(values: Record<string, number>, key: string): Record<string, number> | undefined
function without(values: Record<string, Hatching>, key: string): Record<string, Hatching> | undefined
function without(values: Record<string, string | number | Hatching>, key: string) {
  const { [key]: _, ...rest } = values
  return Object.keys(rest).length > 0 ? rest : undefined
}

// Minus and plus buttons round a count, for a number of parts.
function Counter({
  label,
  count,
  fewer,
  more,
  onStep,
}: {
  label: string
  count: number
  fewer: boolean
  more: boolean
  onStep: (by: number) => void
}) {
  const stepper =
    'flex h-7 w-9 items-center justify-center text-(--primary-text-color) transition-colors hover:bg-fill-strong active:bg-fill-stronger disabled:pointer-events-none disabled:opacity-35'
  return (
    <div className="bg-fill-strong flex items-center justify-self-start overflow-hidden rounded-lg">
      <button
        type="button"
        aria-label={`Fewer ${label.toLowerCase()}`}
        disabled={!fewer}
        onClick={() => onStep(-1)}
        className={stepper}
      >
        <FontAwesomeIcon icon={faMinus} className="size-3" />
      </button>
      <span className="bg-separator h-4 w-px" />
      <span className="w-7 text-center text-xs font-medium tabular-nums">{count}</span>
      <span className="bg-separator h-4 w-px" />
      <button
        type="button"
        aria-label={`More ${label.toLowerCase()}`}
        disabled={!more}
        onClick={() => onStep(1)}
        className={stepper}
      >
        <FontAwesomeIcon icon={faPlus} className="size-3" />
      </button>
    </div>
  )
}

export default function DecorationPanel({
  hass,
  rooms,
  devices,
  decorations,
  models,
  selected,
  onAdd,
  onImportModel,
  onUpdateModel,
  onRemoveModel,
  onUpdate,
  onRemove,
  onBind,
  onDeviceLevels,
  onStandOn,
  onPutOn,
  onPointTop,
  onSelect,
  tries,
  tryStart,
  onTry,
}: Props) {
  const [hovered, setHovered] = useState<DecorationKind | null>(null)
  const [query, setQuery] = useState('')
  // Null until the handle is dragged: the preview is square by default, so
  // it takes the shape of the sidebar it sits in, whatever that is.
  const [previewHeight, setPreviewHeight] = useState<number | null>(null)
  const previewBox = useRef<HTMLDivElement>(null)
  // Dragging starts from whatever the square came out as, which only the
  // laid out element knows.
  const resize = (dy: number) =>
    setPreviewHeight(h => {
      const from = h ?? previewBox.current?.getBoundingClientRect().height ?? 240
      return Math.min(Math.max(from + dy, 120), 520)
    })
  const previewShape = {
    className: cn('bg-fill w-full overflow-hidden rounded-2xl', !previewHeight && 'aspect-square'),
    style: previewHeight ? { height: previewHeight } : undefined,
  }
  // The item a trash icon in the device's list was clicked on, waiting for
  // the yes.
  const [unbinding, setUnbinding] = useState<DecorationConfig | null>(null)
  // The model whose bin was clicked in the catalog, waiting for the yes.
  const [removing, setRemoving] = useState<DecorationKind | null>(null)
  // A model on its way in, and what went wrong with the last one.
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [linking, setLinking] = useState(false)
  // The model whose own page is open, from its pen in My models or as it
  // comes in, so it is set up before any piece of it is placed.
  const [editing, setEditing] = useState<string | null>(null)
  const [link, setLink] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const bring = async (work: () => Promise<{ id: string; model: ModelConfig }>) => {
    setImporting(true)
    setImportError(null)
    try {
      const { id, model } = await work()
      onImportModel(id, model)
      setEditing(id)
      setLinking(false)
      setLink('')
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'The model could not be imported.')
    } finally {
      setImporting(false)
    }
  }
  const item = selected ? decorations.find(d => d.id === selected) : undefined
  const kind = item ? decorationKind(item.kind) : undefined
  // The built-in piece it is or works as, and the models of mine filed
  // under it, which its style can switch between.
  const category = kind ? behaviour(kind) : undefined
  const sameCategory =
    category && category.family !== MODEL_FAMILY ? modelKinds(models).filter(k => k.like === category.id) : []

  const editingModel = editing ? models?.[editing] : undefined
  if (!item && editing && editingModel) {
    const editingKind = modelKind(modelKindId(editing))
    // A piece of it standing nowhere, for the turntable.
    const shown: DecorationConfig = {
      id: `model-page:${editing}`,
      kind: modelKindId(editing),
      room: '',
      position: [0, 0],
    }
    return (
      <div className="flex flex-col gap-3">
        <Sticky>
          <SelectedHeader title={editingModel.name || 'Model'} onBack={() => setEditing(null)} />
          <ModelPreview item={shown} boxRef={previewBox} interactive {...previewShape} />
          <PreviewHandle onDrag={resize} />
        </Sticky>
        <ModelSettings id={editing} model={editingModel} onUpdateModel={onUpdateModel} full />
        <button
          type="button"
          disabled={rooms.length === 0 || !editingKind}
          className={cn(plainButton, 'w-full')}
          style={{ color: accent }}
          onClick={() => {
            if (!editingKind) return
            setEditing(null)
            onAdd(editingKind)
          }}
        >
          <FontAwesomeIcon icon={faPlus} className="size-3" />
          Place one
        </button>
        <p className={note}>
          {rooms.length === 0
            ? 'Draw a room first, then place pieces of it.'
            : 'Everything here is the model’s own: pieces placed from it start this way, and each can still be changed on its own.'}
        </p>
      </div>
    )
  }

  if (item && kind) {
    const boundDevice = devices.find(d => d.decorations?.includes(item.id))
    const boundSignals = hass && boundDevice ? deviceSignals(hass, boundDevice.entity_id) : []
    const channels = hass && boundDevice ? levelChannels(hass, boundDevice.entity_id) : []
    // A light piece takes a color of its own for when its device has none.
    const isLight = kind.expresses.includes('color')
    const deviceColored = boundSignals.includes('color') || boundSignals.includes('warmth')
    const deviceDimmed = boundSignals.includes('level')
    const lightNote =
      deviceColored && deviceDimmed
        ? 'Its device gives its own color and brightness, which show instead.'
        : deviceDimmed
          ? 'Its device gives its own brightness, which shows instead. It glows in this color when on.'
          : deviceColored
            ? 'Its device gives its own color, which shows instead. It glows at this brightness when on.'
            : 'How it glows when on, for a device that gives no color or brightness of its own, such as a switch.'
    // The other pieces the same device stands behind, so what it drives can
    // be seen and let go of from here.
    const siblings = (boundDevice?.decorations ?? [])
      .filter(id => id !== item.id)
      .map(id => decorations.find(d => d.id === id))
      .filter((d): d is DecorationConfig => !!d)
    // What a device already stands behind, named by the pieces themselves.
    const driving = (entityId: string) =>
      (devices.find(d => d.entity_id === entityId)?.decorations ?? [])
        .map(id => decorations.find(x => x.id === id))
        .filter((d): d is DecorationConfig => !!d)
        .map(d => ({ id: d.id, label: decorationKind(d.kind)?.label ?? d.kind }))
    // Entities that drive at least one of the things this item can show,
    // the ones that fit best first: a device of the piece's own kind, a
    // cover for a blind, then the ones that show the most of it. A device
    // can stand behind several pieces at once, so one already in use is
    // still on offer.
    const shared = (entityId: string) =>
      hass ? deviceSignals(hass, entityId).filter(x => kind.expresses.includes(x)).length : 0
    const own = preferredDomains(kind)
    const ownKind = (entityId: string) =>
      (own.includes(entityId.split('.')[0]) ? 1 : 0) +
      // A home battery's own kind of sensor comes first, among all the rest.
      (kind.id === 'home_battery' && hass?.states[entityId]?.attributes.device_class === 'battery' ? 1 : 0)
    const switches = hass ? onOffEntities(hass) : []
    // A home battery is made to show a battery sensor, which is otherwise
    // left out as one of the many a home has.
    const fits = (hass ? placeableEntities(hass, kind.id === 'home_battery' ? ['battery'] : []) : [])
      .filter(e => shared(e.entity_id) > 0)
      .sort(
        (a, b) =>
          ownKind(b.entity_id) - ownKind(a.entity_id) ||
          shared(b.entity_id) - shared(a.entity_id) ||
          a.name.localeCompare(b.name),
      )
    // The heights it can stand at where it is: the floor, its own height
    // and the tops under it.
    // Only what is on its own floor, since `rooms` are that floor's.
    const levels = levelsAt(
      item,
      decorations.filter(d => d.id === item.id || rooms.some(r => r.id === d.room)),
    )
    const levelAt = levels.findIndex(l => l.current)
    // Every top in the room it could go on, each named after its kind and
    // numbered when the room has more than one of that kind.
    const tops = topsFor(item, decorations)
    const topName = (top: DecorationConfig) => {
      const label = decorationKind(top.kind)?.label ?? top.kind
      const same = tops.filter(t => t.kind === top.kind)
      return same.length > 1 ? `${label} ${same.indexOf(top) + 1}` : label
    }
    const levelName = (l: (typeof levels)[number]) => {
      const under = l.on ? decorations.find(d => d.id === l.on) : undefined
      if (under) return tops.includes(under) ? topName(under) : (decorationKind(under.kind)?.label ?? under.kind)
      return l.floor ? 'The floor' : 'On its own'
    }
    // Standing on nothing, its height is its own, set by hand. A piece put
    // on the floor stands at none.
    const riding = levels.length > 0
    const standing = riding && levelAt >= 0 ? levels[levelAt] : undefined
    const free = riding && !standing?.on
    const ownHeight = item.floor ? 0 : paramValue(kind, item.params, 'lift', item.variant)
    const liftParam = kind.params.find(x => x.id === 'lift')
    const itemRoom = rooms.find(r => r.id === item.room)
    // A piece on a wall turns to face into the room, as it does when it is
    // put there. Any other piece faces straight ahead.
    const defaultRotation = kind.mount === 'wall' && itemRoom ? snapToWall(item.position, itemRoom.points).rotation : 0
    const roomIndex = rooms.findIndex(r => r.id === item.room)
    const roomTag = itemRoom ? (
      <span
        className="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-black/80"
        style={{ backgroundColor: itemRoom.color ?? ROOM_COLORS[roomIndex % ROOM_COLORS.length] }}
      >
        {itemRoom.name ?? itemRoom.id}
      </span>
    ) : undefined
    return (
      <div className="flex flex-col gap-3">
        <Sticky>
          <SelectedHeader title={kind.label} tag={roomTag} onBack={() => onSelect(null)} />
          <ModelPreview item={item} boxRef={previewBox} interactive {...previewShape} />
          <PreviewHandle onDrag={resize} />
          <Signals signals={kind.expresses} accent={accent} />
        </Sticky>

        <div className={group}>
          {/* Which style of the kind this one is. A pendant is listed once in
            the catalog and says here which of them it is. */}
          {/* My models put in the same category show here too, so a ceiling
            light placed from the catalog can become one of them and back. */}
          {isModelKind(kind) || (kind.variants && kind.variants.length > 1) || sameCategory.length > 0 ? (
            <label className={cn(row, 'grid-cols-[96px_1fr_24px]')}>
              Style
              <Select
                aria-label="Style"
                value={isModelKind(kind) ? kind.id : (decorationVariant(kind, item.variant)?.id ?? '')}
                options={[
                  ...(category!.variants && category!.variants.length > 0
                    ? category!.variants.map(v => ({ value: v.id, label: v.label, area: category!.label }))
                    : category !== kind
                      ? [{ value: '', label: category!.label, area: category!.label }]
                      : []),
                  ...sameCategory.map(k => ({ value: k.id, label: k.label, area: 'My models' })),
                ]}
                onChange={v => {
                  if (v.startsWith('model:')) {
                    // The model takes the piece's place, keeping where it
                    // stands and what it stands for, at its own size.
                    if (v !== item.kind) onUpdate(item.id, { kind: v, variant: undefined, params: undefined })
                  } else if (kind !== category)
                    onUpdate(item.id, { kind: category!.id, variant: v || undefined, params: undefined })
                  else onUpdate(item.id, { variant: v, params: withoutStyleDefaults(kind, item.params, v) })
                }}
              />
              <ResetButton
                label="Style"
                changed={kind !== category || decorationVariant(kind, item.variant)?.id !== kind.variants?.[0]?.id}
                onReset={() =>
                  kind !== category
                    ? onUpdate(item.id, { kind: category!.id, variant: undefined, params: undefined })
                    : onUpdate(item.id, {
                        variant: undefined,
                        params: kind.variants?.[0]
                          ? withoutStyleDefaults(kind, item.params, kind.variants[0].id)
                          : undefined,
                      })
                }
              />
            </label>
          ) : null}

          {styleParams(kind, item.variant, item.params).map(p => {
            // Read through the catalog, so a size saved before this slider's
            // steps changed shows on a stop rather than between two of them.
            const value = paramValue(kind, item.params, p.id, item.variant)
            // What it starts at for this style: a pendant's real size. Going
            // back to it forgets the saved value, so the item follows its
            // style again.
            const initial = paramValue(kind, undefined, p.id, item.variant)
            const reset = (
              <ResetButton
                label={p.label}
                changed={value !== initial}
                onReset={() => onUpdate(item.id, { params: without(item.params ?? {}, p.id) })}
              />
            )
            // A two state parameter is a switch, not a slider with two stops.
            if (p.toggle)
              return (
                <label key={p.id} className={cn(row, 'grid-cols-[96px_1fr_24px]')}>
                  {p.label}
                  <Switch
                    checked={value > 0.5}
                    accent={accent}
                    label={p.label}
                    onChange={on => onUpdate(item.id, { params: { ...item.params, [p.id]: on ? 1 : 0 } })}
                  />
                  {reset}
                </label>
              )
            // A place in a row is stepped through with a button, and wraps
            // round however many places there are now.
            if (p.cycle) {
              const count = cycleLength(kind, item.params, item.variant)
              const at = ((Math.round(value) % count) + count) % count
              return (
                <div key={p.id} className={cn(row, 'grid-cols-[96px_1fr_24px]')}>
                  {p.label}
                  <button
                    type="button"
                    disabled={count < 2}
                    onClick={() => onUpdate(item.id, { params: { ...item.params, [p.id]: (at + 1) % count } })}
                    className={cn(plainButton, 'h-7 justify-self-start px-2.5 text-xs tabular-nums')}
                  >
                    <FontAwesomeIcon icon={faArrowsRotate} className="size-3" />
                    {at + 1} of {count}
                  </button>
                  {reset}
                </div>
              )
            }
            // A count the size gives, with parts added or taken away. The
            // buttons show and step the count that results, and the value
            // saved is how far it is from what the size gives.
            if (p.adjust) {
              const { count, max } = adjustedCount(kind, item.params, item.variant)
              const step = (by: number) =>
                onUpdate(item.id, { params: { ...item.params, [p.id]: Math.round(value) + by } })
              return (
                <div key={p.id} className={cn(row, 'grid-cols-[96px_1fr_24px]')}>
                  {p.label}
                  <Counter
                    label={p.label}
                    count={count}
                    fewer={count > 0 && value > p.min}
                    more={count < max && value < p.max}
                    onStep={step}
                  />
                  {reset}
                </div>
              )
            }
            // A count the size gives on Auto, or one of its own. Stepping
            // from Auto starts from the count the size gives, and the reset
            // goes back to Auto.
            if (p.auto) {
              const { count, fewest, most } = countValue(kind, item.params, item.variant)
              const step = (by: number) =>
                onUpdate(item.id, {
                  params: { ...item.params, [p.id]: Math.min(Math.max(count + by, fewest), most) },
                })
              return (
                <div key={p.id} className={cn(row, 'grid-cols-[96px_1fr_24px]')}>
                  {p.label}
                  <div className="flex items-center gap-2">
                    <Counter label={p.label} count={count} fewer={count > fewest} more={count < most} onStep={step} />
                    {value === 0 && <span className="text-label-2 text-xs">Auto</span>}
                  </div>
                  {reset}
                </div>
              )
            }
            return (
              <label key={p.id} className={cn(row, 'grid-cols-[96px_1fr_56px_24px]')}>
                {p.label}
                <Slider
                  min={p.min}
                  max={p.max}
                  step={p.step}
                  value={value}
                  onChange={e => onUpdate(item.id, { params: { ...item.params, [p.id]: Number(e.target.value) } })}
                />
                <span className="text-label-2 text-right text-xs tabular-nums">
                  {/* The parameter says its unit, and means meters when silent. */}
                  {p.unit === undefined ? `${value.toFixed(2)} m` : `${value}${p.unit}`}
                </span>
                {reset}
              </label>
            )
          })}
          <label className={cn(row, 'grid-cols-[96px_1fr_56px_24px]')}>
            Rotation
            {/* On the same five degree steps the handle on the plan turns it by. */}
            <Slider
              min={0}
              max={355}
              step={5}
              value={item.rotation ?? 0}
              onChange={e => onUpdate(item.id, { rotation: Number(e.target.value) })}
            />
            <span className="text-label-2 text-right text-xs tabular-nums">{item.rotation ?? 0}°</span>
            <ResetButton
              label="Rotation"
              changed={(item.rotation ?? 0) !== defaultRotation}
              onReset={() => onUpdate(item.id, { rotation: defaultRotation })}
            />
          </label>
          {/* The four square turns in one press. A wall piece faces its wall
              whichever way it is turned, so it has none. */}
          {kind.mount !== 'wall' && (
            <div className={cn(row, 'grid-cols-[96px_1fr_56px_24px]')}>
              Turn
              <div className="border-line col-span-2 flex rounded-lg border-2 p-0.5">
                {[0, 90, 180, 270].map(angle => (
                  <button
                    key={angle}
                    type="button"
                    aria-pressed={(item.rotation ?? 0) === angle}
                    onClick={() => onUpdate(item.id, { rotation: angle })}
                    className={cn(
                      'flex-1 rounded-[6px] py-1 text-xs font-medium tabular-nums transition-colors',
                      (item.rotation ?? 0) === angle
                        ? 'bg-tint-fill text-on-tint font-semibold'
                        : 'text-label-2 hover:text-(--primary-text-color)',
                    )}
                  >
                    {angle}°
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* An imported model's name and mount are the model's own, so
            they change every piece placed from it. */}
        {isModelKind(kind) &&
          (() => {
            const id = modelIdOf(kind.id)
            const model = id ? models?.[id] : undefined
            if (!id || !model) return null
            return <ModelSettings id={id} model={model} onUpdateModel={onUpdateModel} />
          })()}

        {/* How high it stands: on the floor, on a top, or at a height of
            its own. Every piece that can stand on others has it, so a piece
            on bare floor still says how to get it up onto something. */}
        {standing && (
          <div className={group}>
            <p className={groupTitle}>Standing on</p>
            {/* Up and down through the heights there are where it stands. */}
            <div className="flex items-center gap-2 text-[13px]">
              <span className="min-w-0 flex-1 truncate">
                {levelName(standing)}
                <span className="text-label-2 ml-2 text-xs tabular-nums">{Math.round(standing.height * 100)} cm</span>
              </span>
              {(
                [
                  [-1, 'Lower', faChevronDown],
                  [1, 'Higher', faChevronUp],
                ] as const
              ).map(([by, label, icon]) => (
                <button
                  key={label}
                  type="button"
                  aria-label={label}
                  title={levels[levelAt + by] ? `${label}: ${levelName(levels[levelAt + by])}` : label}
                  disabled={!levels[levelAt + by]}
                  onClick={() => onStandOn(item.id, levels[levelAt + by])}
                  className={cn(iconButton, 'bg-fill-strong hover:bg-fill-stronger size-7')}
                >
                  <FontAwesomeIcon icon={icon} className="size-3" />
                </button>
              ))}
            </div>
            {/* Straight onto any top in the room, wherever it is now. The
                one it stands on reads as picked. */}
            {tops.length > 0 && (
              <div className={cn(row, 'grid-cols-[96px_1fr] items-start')}>
                <span className="pt-1">Move onto</span>
                <div className="flex flex-wrap gap-1.5" onPointerLeave={() => onPointTop(null)}>
                  {tops.map(top => {
                    const on = standing.on === top.id
                    return (
                      <button
                        key={top.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => onPutOn(item.id, top.id)}
                        onPointerEnter={() => onPointTop(top.id)}
                        onFocus={() => onPointTop(top.id)}
                        onBlur={() => onPointTop(null)}
                        className={cn(
                          'rounded-[5px] px-2.5 py-1 text-xs font-semibold transition-colors',
                          on
                            ? 'text-on-tint'
                            : 'bg-fill-strong hover:bg-fill-stronger text-label-2 hover:text-(--primary-text-color)',
                        )}
                        style={on ? { backgroundColor: accent } : undefined}
                      >
                        {topName(top)}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
            {/* By hand, for whatever it stands on that is not a top of its
                own: a model of your own, the inside of a cabinet. */}
            {free && liftParam && (
              <label className={cn(row, 'grid-cols-[96px_1fr_56px_24px]')}>
                Off floor
                <Slider
                  min={liftParam.min}
                  max={liftParam.max}
                  step={liftParam.step}
                  value={ownHeight}
                  onChange={e =>
                    onUpdate(item.id, { floor: undefined, params: { ...item.params, lift: Number(e.target.value) } })
                  }
                />
                <span className="text-label-2 text-right text-xs tabular-nums">{ownHeight.toFixed(2)} m</span>
                <ResetButton
                  label="Off floor"
                  changed={item.floor === true || item.params?.lift !== undefined}
                  onReset={() => onUpdate(item.id, { floor: undefined, params: without(item.params ?? {}, 'lift') })}
                />
              </label>
            )}
            {free && (
              <p className={note}>
                {tops.length > 0
                  ? 'Drag it onto a desk, table, shelf or counter on the plan, or pick one above, to stand it on top.'
                  : 'Drag it onto a desk, table, shelf or counter on the plan to stand it on top, or raise it by hand.'}
              </p>
            )}
          </div>
        )}

        {/* The photo on a piece of wall art, shrunk as it is chosen. The
            frame takes the picture's shape, keeping its width. */}
        {kind.id === 'wall_art' && (
          <div className={group}>
            <p className={groupTitle}>Picture</p>
            {item.image && (
              <img src={item.image} alt="" className="border-line max-h-40 w-full rounded-md border-2 object-contain" />
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className={cn(plainButton, 'cursor-pointer', !item.image && 'col-span-2')}>
                {item.image ? 'Change' : 'Choose picture'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async e => {
                    const file = e.currentTarget.files?.[0]
                    e.currentTarget.value = ''
                    if (!file) return
                    const { image, aspect } = await artImage(file)
                    const wide = paramValue(kind, item.params, 'width', item.variant)
                    const tallParam = kind.params.find(x => x.id === 'tall')!
                    const tall = Math.min(Math.max(wide / aspect, tallParam.min), tallParam.max)
                    onUpdate(item.id, { image, params: { ...item.params, tall: Math.round(tall * 100) / 100 } })
                  }}
                />
              </label>
              {item.image && (
                <button type="button" className={plainButton} onClick={() => onUpdate(item.id, { image: undefined })}>
                  Remove
                </button>
              )}
            </div>
            <p className={note}>
              {item.image
                ? 'Kept small, about 512 pixels across, which is all a picture on a wall needs. If the frame is a different shape, the picture is cropped evenly to fit.'
                : 'Take a photo of the piece or pick one. Without one it shows a simple abstract in the colors below.'}
            </p>
          </div>
        )}

        {/* The surface of each part is part of what the piece is. Only its
            color is the viewer's to pick. */}
        <div className={group}>
          <p className={groupTitle}>Colors</p>
          {Object.entries(kindColors(kind, item.variant)).map(([slot, fallback]) => (
            <label key={slot} className={cn(row, 'grid-cols-[96px_1fr_24px] capitalize')}>
              {slot}
              <ColorWell
                value={item.colors?.[slot] ?? fallback}
                onChange={v => onUpdate(item.id, { colors: { ...item.colors, [slot]: v } })}
              />
              <ResetButton
                label={slot}
                changed={
                  item.colors?.[slot] !== undefined && item.colors[slot].toLowerCase() !== fallback.toLowerCase()
                }
                onReset={() => onUpdate(item.id, { colors: without(item.colors ?? {}, slot) })}
              />
            </label>
          ))}
        </div>

        {/* How each color is shaded in a room card's line drawing. Left on
            Auto, the drawing picks the lines by how dark the color is. */}
        <div className={group}>
          <p className={groupTitle}>Hatching</p>
          {Object.keys(kindColors(kind, item.variant)).map(slot => {
            const set = item.hatching?.[slot]
            const apart = set?.spacing ?? DEFAULT_SPACING
            const choose = (next: Hatching | undefined) =>
              onUpdate(item.id, {
                hatching: next ? { ...item.hatching, [slot]: next } : without(item.hatching ?? {}, slot),
              })
            return (
              <div key={slot} className="flex flex-col gap-1.5">
                <label className={cn(row, 'grid-cols-[96px_1fr_24px] capitalize')}>
                  {slot}
                  <select
                    aria-label={`${slot} hatching lines`}
                    className={cn(field, 'normal-case')}
                    value={set ? String(set.lines) : 'auto'}
                    onChange={e =>
                      choose(e.target.value === 'auto' ? undefined : { lines: Number(e.target.value), spacing: apart })
                    }
                  >
                    <option value="auto">Auto, by how dark</option>
                    {HATCH_LINES.map((name, lines) => (
                      <option key={name} value={lines}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <ResetButton label={`${slot} hatching`} changed={!!set} onReset={() => choose(undefined)} />
                </label>
                {set && set.lines > 0 && (
                  <label className={cn(row, 'grid-cols-[96px_1fr_56px_24px]')}>
                    <span className="text-label-2 pl-3">Spacing</span>
                    <Slider
                      min={2}
                      max={WIDEST_SPACING}
                      step={0.5}
                      aria-label={`${slot} hatching spacing`}
                      value={apart}
                      onChange={e => choose({ ...set, spacing: Number(e.target.value) })}
                    />
                    <span className="text-label-2 text-right text-xs tabular-nums">{apart} px</span>
                    <span />
                  </label>
                )}
              </div>
            )
          })}
          <p className={note}>
            Only seen on a room card drawn as a line drawing. Spacing is the gap between lines: smaller is darker.
          </p>
        </div>

        {/* What it is filled with in a line drawing while it is on, behind
            its hatching: a light's own color, a color of its own, or nothing. */}
        {(isLight || kind.expresses.includes('toggle')) &&
          (() => {
            const chosen = fillSetting(item.drawing_fill, isLight)
            const custom = chosen !== 'light' && chosen !== 'none'
            const lastCustom = custom ? chosen : DEFAULT_FILL
            return (
              <div className={group}>
                <p className={groupTitle}>Fill when on</p>
                <label className={cn(row, 'grid-cols-[96px_1fr_24px]')}>
                  Fill
                  <select
                    aria-label="Fill when on"
                    className={field}
                    value={custom ? 'custom' : chosen}
                    onChange={e =>
                      onUpdate(item.id, {
                        drawing_fill: e.target.value === 'custom' ? lastCustom : e.target.value,
                      })
                    }
                  >
                    {isLight && <option value="light">The color it is lit</option>}
                    <option value="custom">A color of its own</option>
                    <option value="none">None</option>
                  </select>
                  <ResetButton
                    label="Fill when on"
                    changed={item.drawing_fill !== undefined}
                    onReset={() => onUpdate(item.id, { drawing_fill: undefined })}
                  />
                </label>
                {custom && (
                  <label className={cn(row, 'grid-cols-[96px_1fr_24px]')}>
                    <span className="text-label-2 pl-3">Color</span>
                    <ColorWell
                      aria-label="Fill color"
                      value={chosen}
                      onChange={v => onUpdate(item.id, { drawing_fill: v })}
                    />
                    <span />
                  </label>
                )}
                <p className={note}>
                  Only seen in a line drawing: while it is on, the piece is filled with this color behind its lines.
                </p>
              </div>
            )
          })()}

        {/* How a light glows when its device does not say: a switch, or a
            light with only a brightness. Each control stands, greyed out,
            while the device gives that one itself, so it is still there to
            set and is kept for a device that does not. */}
        {isLight && (
          <div className={group}>
            <p className={groupTitle}>Light</p>
            <label className={cn(row, 'grid-cols-[96px_1fr_24px]', deviceColored && 'opacity-40')}>
              Color
              <ColorWell
                aria-label="Light color"
                disabled={deviceColored}
                value={item.light_color ?? LIGHT_GLOW_COLOR}
                onChange={v => onUpdate(item.id, { light_color: v })}
              />
              <ResetButton
                label="Light color"
                changed={
                  !deviceColored &&
                  item.light_color !== undefined &&
                  item.light_color.toLowerCase() !== LIGHT_GLOW_COLOR.toLowerCase()
                }
                onReset={() => onUpdate(item.id, { light_color: undefined })}
              />
            </label>
            <label className={cn(row, 'grid-cols-[96px_1fr_56px_24px]', deviceDimmed && 'opacity-40')}>
              Brightness
              <Slider
                min={0.05}
                max={1}
                step={0.05}
                aria-label="Light brightness"
                disabled={deviceDimmed}
                value={item.light_brightness ?? 1}
                onChange={e => {
                  const value = Number(e.target.value)
                  onUpdate(item.id, { light_brightness: value < 1 ? value : undefined })
                }}
              />
              <span className="text-label-2 text-right text-xs tabular-nums">
                {Math.round((item.light_brightness ?? 1) * 100)}%
              </span>
              <ResetButton
                label="Light brightness"
                changed={!deviceDimmed && item.light_brightness !== undefined && item.light_brightness !== 1}
                onReset={() => onUpdate(item.id, { light_brightness: undefined })}
              />
            </label>
            <p className={note}>{lightNote}</p>
          </div>
        )}

        {/* Every look the piece has, tried in the editor only. One with a
            device starts from the device and never changes the real one. */}
        {canTry(kind) &&
          (boundDevice ? (
            <TrySection
              kind={kind}
              state={tries[item.id]}
              start={tryStart(item.id, kind)}
              accent={accent}
              onChange={s => onTry(item.id, s)}
            />
          ) : (
            // With no device, the state set here is the one it keeps on the
            // dashboard. A state tried by a click in 3D gives way to it.
            <TrySection
              kind={kind}
              state={item.rest}
              start={initialTry(kind)}
              accent={accent}
              saved
              onChange={s => {
                onTry(item.id, null)
                if (!s) return onUpdate(item.id, { rest: undefined })
                const { presses: _, ...rest } = s
                onUpdate(item.id, { rest })
              }}
            />
          ))}

        {/* What in Home Assistant this piece stands for. Only entities that
            can drive at least one thing the item does are on offer, each
            listed with the controls it brings. */}
        <div className={group}>
          <p className={groupTitle}>Device</p>
          {kind.expresses.length === 0 ? (
            <p className={note}>This item shows nothing a device could drive, so it stands for nothing.</p>
          ) : (
            <>
              <Select
                aria-label="Device"
                value={boundDevice?.entity_id ?? ''}
                style={boundDevice ? { borderColor: EDITOR_BOUND_COLOR } : undefined}
                options={[
                  { value: '', label: 'None' },
                  // Each entity says what it brings, as the icons used
                  // everywhere else, and lists the pieces it already drives
                  // under its name: one to a line, since a device can stand
                  // behind several and that is worth seeing before adding
                  // one more.
                  ...fits.map(e => ({
                    value: e.entity_id,
                    label: e.name,
                    // Found by its area and device too, as well as its id.
                    keywords: [e.entity_id, e.area_name, e.device_name].filter(Boolean).join(' '),
                    area: e.area_name ?? undefined,
                    device: e.device_name ?? undefined,
                    badge: hass ? (
                      <Signals signals={deviceSignals(hass, e.entity_id)} size="sm" accent={accent} />
                    ) : undefined,
                    detail:
                      driving(e.entity_id).length > 0 ? (
                        <span className="text-label-2 block text-xs">
                          {driving(e.entity_id).map(d => (
                            <span key={d.id} className="block truncate">
                              {d.label}
                            </span>
                          ))}
                        </span>
                      ) : undefined,
                  })),
                ]}
                onChange={v => onBind(item.id, v || null)}
              />
              {fits.length === 0 && <p className={note}>Nothing in Home Assistant drives what this item shows.</p>}
              {boundDevice && (
                <>
                  <Signals signals={boundSignals} accent={accent} />
                  {/* Which of the device's percentages drives each of the
                      item's: how far it opens, how far it tilts. Only worth
                      asking when there is a choice to make. */}
                  {channels.length > 0 &&
                    (channels.length > 1 || itemLevels(kind).length > 1) &&
                    itemLevels(kind).map(level => (
                      <label key={level.id} className={cn(row, 'grid-cols-[96px_1fr]')}>
                        {level.label}
                        <Select
                          aria-label={level.label}
                          value={boundDevice.levels?.[level.id] ?? ''}
                          options={[
                            {
                              value: '',
                              label: level.id === 'tilt' ? 'None' : (channels[0]?.label ?? 'None'),
                            },
                            ...channels.map(ch => ({ value: ch.id, label: ch.label })),
                          ]}
                          onChange={v =>
                            onDeviceLevels(boundDevice.entity_id, { ...boundDevice.levels, [level.id]: v })
                          }
                        />
                      </label>
                    ))}
                  {/* The other pieces this same device drives. A row goes to
                      that piece, the bin lets go of it. */}
                  {siblings.length > 0 && (
                    <div className="flex flex-col gap-0.5">
                      <p className={cn(groupTitle, 'mt-1 mb-0.5')}>Also driving</p>
                      {siblings.map(other => {
                        const k = decorationKind(other.kind)
                        const room = rooms.find(r => r.id === other.room)
                        return (
                          <div key={other.id} className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onSelect(other.id)}
                              className="hover:bg-fill-strong active:bg-fill-stronger flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-[13px] transition-colors"
                            >
                              <FontAwesomeIcon
                                icon={decorationIcon(other.kind, k?.family ?? 'decor')}
                                className="text-label-2 size-3.5 shrink-0"
                              />
                              <span className="min-w-0 flex-1 truncate">{k?.label ?? other.kind}</span>
                              {room && <span className="text-label-2 shrink-0 text-xs">{room.name ?? room.id}</span>}
                            </button>
                            <button
                              type="button"
                              aria-label={`Unbind ${k?.label ?? other.kind}`}
                              onClick={() => setUnbinding(other)}
                              className="text-danger/70 hover:bg-danger/10 hover:text-danger flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors"
                            >
                              <FontAwesomeIcon icon={faTrash} className="size-3.5" />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  )}
                  {/* A cover that reports this piece the other way round,
                      an awning whose motor calls it closed when it is out,
                      is read back to front. */}
                  {invertible(kind) && (
                    <>
                      <label className={cn(row, 'grid-cols-[1fr_auto]')}>
                        Invert its state
                        <Switch
                          checked={!!item.invert}
                          accent={accent}
                          label="Invert its state"
                          onChange={on => onUpdate(item.id, { invert: on || undefined })}
                        />
                      </label>
                      <p className={note}>
                        {item.invert
                          ? `This ${kind.label.toLowerCase()} is open when the device says closed or off, and shut when it says open or on.`
                          : `For a device that reports this ${kind.label.toLowerCase()} the other way round, open when it is shut.`}
                      </p>
                    </>
                  )}
                  <label className={cn(row, 'grid-cols-[1fr_auto]')}>
                    Only show its state
                    <Switch
                      checked={!!item.show_only}
                      accent={accent}
                      label="Only show its state"
                      onChange={on => onUpdate(item.id, { show_only: on || undefined })}
                    />
                  </label>
                  <p className={note}>
                    {item.show_only
                      ? "Clicking this item in 3D opens the device's own dialog in Home Assistant, and never switches it."
                      : "Clicking this item in 3D acts on the device. Right click it, or hold it on a touch screen, for the device's own dialog in Home Assistant, where brightness, color and the rest live."}
                  </p>
                </>
              )}
            </>
          )}
        </div>

        {/* An entity that decides whether the piece is there at all, like a
            helper switched on for Christmas. The editor keeps showing it. */}
        <div className={group}>
          <p className={groupTitle}>Shown by</p>
          <Select
            aria-label="Shown by"
            value={item.show_when?.entity ?? ''}
            options={[
              { value: '', label: 'Always shown' },
              ...(item.show_when?.entity && !switches.some(e => e.entity_id === item.show_when?.entity)
                ? [{ value: item.show_when.entity, label: item.show_when.entity }]
                : []),
              ...switches.map(e => ({
                value: e.entity_id,
                label: e.name,
                keywords: [e.entity_id, e.area_name].filter(Boolean).join(' '),
                area: e.area_name ?? undefined,
              })),
            ]}
            onChange={v =>
              onUpdate(item.id, {
                show_when: v
                  ? { entity: v, ...(item.show_when?.state ? { state: item.show_when.state } : {}) }
                  : undefined,
              })
            }
          />
          {item.show_when?.entity && (
            <>
              <label className={cn(row, 'grid-cols-[1fr_auto]')}>
                Show while it is off
                <Switch
                  checked={item.show_when.state === 'off'}
                  accent={accent}
                  label="Show while it is off"
                  onChange={off =>
                    onUpdate(item.id, {
                      show_when: { entity: item.show_when!.entity, ...(off ? { state: 'off' } : {}) },
                    })
                  }
                />
              </label>
              <p className={note}>
                {`On the dashboard this ${kind.label.toLowerCase()} is only there while ${
                  hass ? entityName(hass, item.show_when.entity) : item.show_when.entity
                } is ${item.show_when.state ?? 'on'}, and so is anything standing on it. Here in the editor it always shows.`}
              </p>
            </>
          )}
          {!item.show_when?.entity && (
            <p className={note}>
              Pick an on and off entity, like a toggle helper, to show this item only while it is on.
            </p>
          )}
          {/* A door or a tall piece fades while it hides a device behind it,
              unless it is kept solid. */}
          <label className={cn(row, 'grid-cols-[1fr_auto]')}>
            Always solid
            <Switch
              checked={!!item.solid}
              accent={accent}
              label="Always solid"
              onChange={on => onUpdate(item.id, { solid: on || undefined })}
            />
          </label>
          <p className={note}>
            {`On, this ${kind.label.toLowerCase()} never turns see-through when it stands in front of a device.`}
          </p>
        </div>

        <button type="button" onClick={() => onRemove(item.id)} className={deleteButton}>
          <FontAwesomeIcon icon={faTrash} className="size-3.5" />
          Delete {kind.label}
        </button>

        <AlertDialog open={unbinding !== null} onOpenChange={open => !open && setUnbinding(null)}>
          <AlertDialogHeader>
            <AlertDialogTitle>Let go of this piece?</AlertDialogTitle>
            <AlertDialogDescription>
              {decorationKind(unbinding?.kind ?? '')?.label ?? 'The item'} stops standing in for this device. The piece
              itself stays on the plan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setUnbinding(null)}>Keep it</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (unbinding) onBind(unbinding.id, null)
                setUnbinding(null)
              }}
            >
              Unbind
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialog>
      </div>
    )
  }

  const families = [...new Set(DECORATION_KINDS.map(k => k.family))]
  const mine = modelKinds(models)
  const piecesOf = (kind: DecorationKind) => decorations.filter(d => d.kind === kind.id).length
  const previewItem: DecorationConfig | null = hovered
    ? { id: 'preview', kind: hovered.id, room: '', position: [0, 0] }
    : null

  return (
    <div className="flex flex-col gap-3">
      {rooms.length === 0 && (
        <p className="bg-fill text-label-2 rounded-xl px-3 py-2.5 text-[13px]">
          Draw a room first, with the draw tool.
        </p>
      )}

      <Sticky>
        <div ref={previewBox} {...previewShape}>
          {previewItem ? (
            <ModelPreview item={previewItem} className="h-full w-full" />
          ) : (
            <div className="text-label-2 flex h-full items-center justify-center text-xs">
              Hover an item to preview it
            </div>
          )}
        </div>
        <PreviewHandle onDrag={resize} />
        <div className="relative flex min-w-0 items-center">
          <FontAwesomeIcon
            icon={faMagnifyingGlass}
            className="text-label-2 pointer-events-none absolute left-2.5 size-3"
          />
          <input
            className={cn(field, 'h-9 w-full rounded-[10px] pr-8 pl-8')}
            placeholder="Search items"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              aria-label="Clear the search"
              onClick={() => setQuery('')}
              className="bg-label-2/60 hover:bg-label-2 absolute right-2 flex size-[18px] items-center justify-center rounded-full text-(--card-background-color) transition-colors"
            >
              <FontAwesomeIcon icon={faXmark} className="size-2.5" />
            </button>
          )}
        </div>
      </Sticky>

      {/* The models brought in from a file, first since they are the
          viewer's own, with the way to bring in another above them. */}
      {(() => {
        const q = query.trim().toLowerCase()
        const familyMatch = !!q && 'my models'.includes(q)
        const shown = mine.filter(k => !q || familyMatch || k.label.toLowerCase().includes(q))
        if (q && shown.length === 0) return null
        return (
          <div className="flex flex-col gap-1.5">
            <p className={cn(groupTitle, 'px-2')}>{FAMILY_LABELS[MODEL_FAMILY]}</p>
            <div className="bg-fill flex flex-col overflow-hidden rounded-xl p-1">
              {!q && (
                <div className={cn('flex flex-col gap-2 p-1', shown.length > 0 && 'pb-2')}>
                  <div className="grid grid-cols-[1fr_auto] gap-1.5">
                    <button
                      type="button"
                      disabled={importing}
                      onClick={() => fileInput.current?.click()}
                      className={cn(plainButton, 'w-full')}
                    >
                      <FontAwesomeIcon icon={faFileImport} className="size-3" />
                      {importing ? 'Importing...' : 'Import a model'}
                    </button>
                    <button
                      type="button"
                      aria-label="Link to a model file"
                      title="Link to a file in your www folder"
                      aria-pressed={linking}
                      disabled={importing}
                      onClick={() => setLinking(on => !on)}
                      className={cn(plainButton, 'w-9 px-0', linking && 'bg-tint/22')}
                    >
                      <FontAwesomeIcon icon={faLink} className="size-3" />
                    </button>
                  </div>
                  <input
                    ref={fileInput}
                    type="file"
                    multiple
                    accept=".glb,.gltf,.bin,model/gltf-binary,model/gltf+json,image/*"
                    className="hidden"
                    onChange={e => {
                      const files = [...(e.target.files ?? [])]
                      e.target.value = ''
                      if (files.length > 0) void bring(() => importFiles(files, models))
                    }}
                  />
                  {linking && (
                    <form
                      className="grid grid-cols-[1fr_auto] gap-1.5"
                      onSubmit={e => {
                        e.preventDefault()
                        if (link.trim()) void bring(() => importLink(link, models))
                      }}
                    >
                      <input
                        className={field}
                        aria-label="Model link"
                        placeholder="/local/models/chair.glb"
                        value={link}
                        onChange={e => setLink(e.target.value)}
                      />
                      <button type="submit" disabled={importing || !link.trim()} className={plainButton}>
                        Add
                      </button>
                    </form>
                  )}
                  {importError ? (
                    <p className="text-danger text-xs leading-snug">{importError}</p>
                  ) : (
                    <p className={note}>
                      {linking
                        ? 'A file in your Home Assistant www folder, read by every screen that shows the card.'
                        : "A .glb or .gltf file, kept in the card so it shows on every screen. It is drawn in the card's own colors, a color for each of its parts."}
                    </p>
                  )}
                </div>
              )}
              {shown.map(k => (
                <div
                  key={k.id}
                  className={cn(
                    'grid grid-cols-[minmax(0,1fr)_auto_auto] items-center rounded-lg transition-colors',
                    hovered?.id === k.id && 'bg-fill-strong',
                  )}
                  onMouseEnter={() => setHovered(k)}
                  onMouseLeave={() => setHovered(h => (h?.id === k.id ? null : h))}
                >
                  <button
                    type="button"
                    disabled={rooms.length === 0}
                    aria-label={`Add ${k.label}`}
                    onClick={() => onAdd(k)}
                    className="active:bg-fill-stronger grid w-full grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors disabled:cursor-default"
                  >
                    <span className="bg-fill-strong flex size-7 items-center justify-center rounded-[7px]">
                      <FontAwesomeIcon icon={decorationIcon(k.id, k.family)} className="text-label-2 size-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[13px] text-(--primary-text-color)">{k.label}</p>
                      <p className="text-label-2 truncate text-[11px] capitalize">{k.mount}</p>
                    </div>
                    {rooms.length > 0 ? (
                      <span
                        className={cn(
                          'flex size-6 items-center justify-center rounded-[5px] transition-colors',
                          hovered?.id === k.id ? 'bg-tint/22' : 'bg-tint/12',
                        )}
                        style={{ color: accent }}
                      >
                        <FontAwesomeIcon icon={faPlus} className="size-3" />
                      </span>
                    ) : (
                      <span />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={`Set up ${k.label}`}
                    title="Set up this model"
                    onClick={() => {
                      const id = modelIdOf(k.id)
                      if (id) setEditing(id)
                    }}
                    className="text-label-2 hover:bg-fill-strong flex size-7 items-center justify-center rounded-lg transition-colors"
                  >
                    <FontAwesomeIcon icon={faPen} className="size-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${k.label} from my models`}
                    title="Remove from my models"
                    onClick={() => setRemoving(k)}
                    className="text-label-2 hover:bg-danger/10 hover:text-danger mr-1 flex size-7 items-center justify-center rounded-lg transition-colors"
                  >
                    <FontAwesomeIcon icon={faTrash} className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )
      })()}

      {families.map(family => {
        // A family name matches everything in it, so searching kitchen
        // lists the whole kitchen.
        const q = query.trim().toLowerCase()
        const familyMatch = !!q && (FAMILY_LABELS[family] ?? family).toLowerCase().includes(q)
        const shown = DECORATION_KINDS.filter(
          k => k.family === family && (!q || familyMatch || k.label.toLowerCase().includes(q)),
        )
        if (shown.length === 0) return null
        return (
          <div key={family} className="flex flex-col gap-1.5">
            <p className={cn(groupTitle, 'px-2')}>{FAMILY_LABELS[family] ?? family}</p>
            <div className="bg-fill flex flex-col overflow-hidden rounded-xl p-1">
              {shown.map(k => (
                // The whole row adds the piece, not the plus alone: the plus
                // is what the row does, not the only place it can be asked.
                <button
                  key={k.id}
                  type="button"
                  disabled={rooms.length === 0}
                  aria-label={`Add ${k.label}`}
                  onMouseEnter={() => setHovered(k)}
                  onMouseLeave={() => setHovered(h => (h?.id === k.id ? null : h))}
                  onClick={() => onAdd(k)}
                  className={cn(
                    'active:bg-fill-stronger grid w-full grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors disabled:cursor-default',
                    hovered?.id === k.id && 'bg-fill-strong',
                  )}
                >
                  <span className="bg-fill-strong flex size-7 items-center justify-center rounded-[7px]">
                    <FontAwesomeIcon icon={decorationIcon(k.id, k.family)} className="text-label-2 size-3.5" />
                  </span>
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-[13px] text-(--primary-text-color)">
                      <span className="truncate">{k.label}</span>
                      <Signals signals={k.expresses} size="sm" />
                    </p>
                    <p className="text-label-2 truncate text-[11px] capitalize">{k.mount}</p>
                  </div>
                  {rooms.length > 0 ? (
                    <span
                      className={cn(
                        'flex size-6 items-center justify-center rounded-[5px] transition-colors',
                        hovered?.id === k.id ? 'bg-tint/22' : 'bg-tint/12',
                      )}
                      style={{ color: accent }}
                    >
                      <FontAwesomeIcon icon={faPlus} className="size-3" />
                    </span>
                  ) : (
                    <span />
                  )}
                </button>
              ))}
            </div>
          </div>
        )
      })}

      <AlertDialog open={removing !== null} onOpenChange={open => !open && setRemoving(null)}>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {removing?.label ?? 'this model'}?</AlertDialogTitle>
          <AlertDialogDescription>
            {removing && piecesOf(removing) > 0
              ? `It leaves your models, and the ${piecesOf(removing) === 1 ? 'piece' : `${piecesOf(removing)} pieces`} of it on the plan go with it.`
              : 'It leaves your models. Nothing on the plan uses it.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => setRemoving(null)}>Keep it</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              const id = removing ? modelIdOf(removing.id) : null
              if (id) onRemoveModel(id)
              setRemoving(null)
            }}
          >
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialog>
    </div>
  )
}
