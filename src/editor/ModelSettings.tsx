import { DECORATION_KINDS } from '#/decoration/catalog.ts'
import ColorWell from '#/editor/ColorWell.tsx'
import { FAMILY_LABELS } from '#/decoration/icons.ts'
import { MODEL_COLOR } from '#/decoration/models.ts'
import { heavyNote, sizeNote } from '#/editor/importModel.ts'
import { field, group, groupTitle, note, plainButton, row } from '#/editor/look.ts'
import { ResetButton } from '#/editor/panel.tsx'
import { LEVELS, simplerModels, type Simplified } from '#/editor/simplify.ts'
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
import type { ModelConfig } from '#/types.ts'
import { useEffect, useRef, useState } from 'react'

type Props = {
  id: string
  model: ModelConfig
  onUpdateModel: (id: string, patch: Partial<ModelConfig>) => void
  // The whole of it, as the model's own page in My models shows it: its
  // size, the colors its parts start in and its shape too. A piece on the
  // plan shows only what changes every piece of it.
  full?: boolean
}

// A warm white to start a part's own glow color from.
const GLOW_PICK = '#ffd59a'

const thousands = (n: number) => Math.round(n).toLocaleString('en-US')
const round2 = (v: number) => Math.round(v * 100) / 100

// What a model is, for every piece placed from it: its name, where it goes,
// what it works as and the parts that light up. On its own page also its
// starting size and colors, and how detailed its shape is.
export default function ModelSettings({ id, model, onUpdateModel, full = false }: Props) {
  const heavy = heavyNote(model)
  return (
    <>
      <div className={group}>
        <p className={groupTitle}>Model</p>
        <label className={cn(row, 'grid-cols-[96px_1fr]')}>
          Name
          <input
            className={field}
            aria-label="Model name"
            value={model.name}
            onChange={e => onUpdateModel(id, { name: e.target.value })}
            onBlur={e => {
              if (!e.target.value.trim()) onUpdateModel(id, { name: 'Model' })
            }}
          />
        </label>
        <label className={cn(row, 'grid-cols-[96px_1fr]')}>
          Mount
          <Select
            aria-label="Mount"
            value={model.mount ?? 'floor'}
            options={[
              { value: 'floor', label: 'On the floor' },
              { value: 'wall', label: 'On a wall' },
              { value: 'ceiling', label: 'From the ceiling' },
            ]}
            onChange={v => onUpdateModel(id, { mount: v as ModelConfig['mount'] })}
          />
        </label>
        {/* The built-in piece the model stands in for: its category. It
            takes that piece's devices, icon, widget and controls, hangs the
            way it does, and is offered as a style of it. */}
        <label className={cn(row, 'grid-cols-[96px_1fr]')}>
          Category
          <Select
            aria-label="Category"
            value={model.acts_as ?? ''}
            placeholder="None"
            searchPlaceholder="Search pieces"
            options={[
              { value: '', label: 'None' },
              ...DECORATION_KINDS.map(k => ({
                value: k.id,
                label: k.label,
                area: FAMILY_LABELS[k.family] ?? k.family,
                keywords: FAMILY_LABELS[k.family],
              })),
            ]}
            onChange={v => {
              const like = v ? DECORATION_KINDS.find(k => k.id === v) : undefined
              onUpdateModel(id, like ? { acts_as: v, mount: like.mount } : { acts_as: undefined })
            }}
          />
        </label>
        {/* The parts that light up, like a lamp's shade. Ticking one lets
            every piece of the model stand for a light. */}
        <div className={cn(row, 'grid-cols-[96px_1fr] items-start')}>
          <span className="pt-0.5">Glows</span>
          <div className="flex flex-col gap-1">
            {model.parts.map(part => {
              const lit = (model.glow ?? []).includes(part.name)
              // What it glows in: the light's color, its own color, or one
              // chosen here.
              const set = model.glow_colors?.[part.name]
              const mode = !set ? 'light' : set === 'body' ? 'body' : 'own'
              const setGlowColor = (value: string | undefined) => {
                const { [part.name]: _, ...rest } = model.glow_colors ?? {}
                const next = value ? { ...rest, [part.name]: value } : rest
                onUpdateModel(id, { glow_colors: Object.keys(next).length > 0 ? next : undefined })
              }
              return (
                <div key={part.name} className="flex min-w-0 flex-col gap-1">
                  <label className="flex min-w-0 items-center gap-2 text-[13px]">
                    <input
                      type="checkbox"
                      checked={lit}
                      onChange={e => {
                        const rest = (model.glow ?? []).filter(n => n !== part.name)
                        const glow = e.target.checked ? [...rest, part.name] : rest
                        onUpdateModel(id, { glow: glow.length > 0 ? glow : undefined })
                      }}
                    />
                    <span className="truncate">{part.name}</span>
                  </label>
                  {lit && (
                    <div className="grid grid-cols-[1fr_auto] items-center gap-1.5 pl-6">
                      <Select
                        aria-label={`${part.name} glow color`}
                        value={mode}
                        options={[
                          { value: 'light', label: 'Light’s color' },
                          { value: 'body', label: 'Its own color' },
                          { value: 'own', label: 'A color of its own' },
                        ]}
                        onChange={v =>
                          setGlowColor(
                            v === 'light' ? undefined : v === 'body' ? 'body' : mode === 'own' ? set : GLOW_PICK,
                          )
                        }
                      />
                      {mode === 'own' ? (
                        <ColorWell
                          aria-label={`${part.name} glow`}
                          value={set ?? '#ffffff'}
                          onChange={v => setGlowColor(v)}
                        />
                      ) : (
                        <span />
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
        <p className={note}>
          Every piece of this model changes with its name, mount, category and its glowing parts. Put in a category, it
          hangs the way that piece does and shows in the Style list of every piece of it, so a ceiling light already
          placed can be switched to it. A glowing part lights up in the light’s color as Home Assistant sets it, in its
          own color, or in one chosen for it. Working as a built-in piece, it is offered the same devices and shows the
          same icon, widget and controls. A model with a glowing part and nothing else set works as a lamp.
          {full ? '' : ` ${sizeNote(model)}`}
        </p>
        {!full && heavy && <p className="text-xs leading-snug text-[var(--warning-color,#ffa600)]">{heavy}</p>}
      </div>
      {full && <StartingLook id={id} model={model} onUpdateModel={onUpdateModel} />}
      {full && <Detail id={id} model={model} onUpdateModel={onUpdateModel} />}
    </>
  )
}

// The size and colors every new piece of the model starts with.
function StartingLook({ id, model, onUpdateModel }: Props) {
  const sides = ['Width', 'Depth', 'Height'] as const
  return (
    <div className={group}>
      <p className={groupTitle}>Starting size and colors</p>
      {sides.map((label, axis) => (
        <label key={label} className={cn(row, 'grid-cols-[96px_1fr_auto]')}>
          {label}
          <input
            className={field}
            type="number"
            min={0.01}
            max={30}
            step={0.01}
            aria-label={`Starting ${label.toLowerCase()}`}
            value={model.size[axis]}
            onChange={e => {
              const v = Number(e.target.value)
              if (!(v > 0)) return
              const size = [...model.size] as ModelConfig['size']
              size[axis] = Math.min(round2(v), 30)
              onUpdateModel(id, { size })
            }}
          />
          <span className="text-label-2 text-xs">m</span>
        </label>
      ))}
      {model.parts.map(part => {
        const own = model.colors?.[part.name]
        return (
          <label key={part.name} className={cn(row, 'grid-cols-[96px_1fr_24px]')}>
            <span className="truncate" title={part.name}>
              {part.name}
            </span>
            <ColorWell
              aria-label={`${part.name} color`}
              value={own ?? MODEL_COLOR}
              onChange={v => onUpdateModel(id, { colors: { ...model.colors, [part.name]: v } })}
            />
            <ResetButton
              label={part.name}
              changed={own !== undefined}
              onReset={() => {
                const { [part.name]: _gone, ...rest } = model.colors ?? {}
                onUpdateModel(id, { colors: Object.keys(rest).length > 0 ? rest : undefined })
              }}
            />
          </label>
        )
      })}
      <p className={note}>
        What every piece placed from now on starts with. A piece already on the plan keeps any size or color it was
        given; one never changed follows these. Its shape scales with the size.
      </p>
    </div>
  )
}

// The parts of a model as it was imported, from the app's own storage, or
// nothing when they cannot be had.
async function fetchOriginal(stored: string): Promise<ModelConfig['parts'] | undefined> {
  try {
    const r = await fetch(`api/originals/${stored}`)
    return r.ok ? ((await r.json()) as ModelConfig['parts']) : undefined
  } catch {
    return undefined
  }
}

// The simpler versions last worked out, and the shape they came from, so going
// to another piece and back does not work them out again.
let worked: { from: ModelConfig['parts']; levels: Simplified[] } | null = null

// How detailed the shape is, and making it simpler: a shape made for close
// up renders is far finer than a room seen whole needs, and every triangle is
// drawn on every screen that shows the card.
function Detail({ id, model, onUpdateModel }: Props) {
  // Each version is made from the shape as imported, however far it has been
  // simplified since, so any of them can be picked at any time.
  const [from, setFrom] = useState(() => {
    const parts = model.original?.parts ?? model.parts
    return worked?.from === parts ? parts : null
  })
  const levels = from && worked?.from === from ? worked.levels : null
  const [busy, setBusy] = useState<'restoring' | 'working' | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Asking before the original shape is let go.
  const [confirming, setConfirming] = useState(false)
  // Work still going on when the panel closes is dropped.
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])
  const stored = model.parts.some(p => p.vertices && p.triangles)
  const bytes = model.parts.reduce((s, p) => s + (p.vertices?.length ?? 0) + (p.triangles?.length ?? 0), 0)
  const heavy = heavyNote(model)

  // The shape as imported: kept beside the model, fetched from the app, or
  // the one it has when it was never simplified.
  const imported = async () => {
    const original = model.original
    if (!original) return model.parts
    const parts = original.parts ?? (original.stored ? await fetchOriginal(original.stored) : undefined)
    if (!parts) throw new Error('The original could not be fetched. Try again in a moment.')
    return parts
  }
  const attempt = async (what: 'restoring' | 'working', run: () => Promise<void>) => {
    setBusy(what)
    setError(null)
    try {
      await run()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'It could not be simplified.')
    }
    setBusy(null)
  }
  const restore = () =>
    attempt('restoring', async () => {
      const parts = await imported()
      onUpdateModel(id, { parts, triangles: model.original?.triangles ?? model.triangles, original: undefined })
    })
  const work = () =>
    attempt('working', async () => {
      const parts = await imported()
      const made = await simplerModels({ ...model, parts }, () => open.current)
      if (!open.current) return
      worked = { from: parts, levels: made }
      setFrom(parts)
    })
  const pick = (level: Simplified) => {
    if (!from) return
    // The shape as imported stays until the simpler one is kept.
    const original = model.original ?? { parts: from, triangles: model.triangles }
    onUpdateModel(id, { parts: level.parts, triangles: level.triangles, original })
  }
  const full = model.original?.triangles ?? model.triangles
  // Two that came out the same are offered once.
  const offered = (levels ?? [])
    .map((level, i) => ({ level, name: LEVELS[i] }))
    .filter(({ level }, i, all) => level.triangles < full && level.triangles !== all[i - 1]?.level.triangles)
  return (
    <div className={group}>
      <p className={groupTitle}>Detail</p>
      <p className="text-[13px]">
        {thousands(model.triangles)} triangles
        {stored ? `, ${Math.max(1, Math.round(bytes / 1000))} kB in the card` : ''}
      </p>
      {heavy && <p className="text-xs leading-snug text-[var(--warning-color,#ffa600)]">{heavy}</p>}
      {stored ? (
        <>
          {/* A simplified shape keeps the original beside it until it is
              confirmed, so it can be had back. */}
          {model.original && (
            <div className="bg-fill flex flex-col gap-2 rounded-xl p-2.5">
              <p className="text-[13px]">
                Simplified from {thousands(model.original.triangles)} triangles. The original is kept until you choose.
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button type="button" className={plainButton} disabled={!!busy} onClick={() => void restore()}>
                  {busy === 'restoring' ? 'Restoring...' : 'Restore original'}
                </button>
                <button type="button" className={plainButton} disabled={!!busy} onClick={() => setConfirming(true)}>
                  Keep simplified
                </button>
              </div>
            </div>
          )}
          {!levels && (
            <button type="button" className={cn(plainButton, 'w-full')} disabled={!!busy} onClick={() => void work()}>
              {busy === 'working' ? 'Working it out...' : 'Find simpler versions'}
            </button>
          )}
          {levels && offered.length === 0 && <p className={note}>It is already as simple as it can be.</p>}
          {offered.length > 0 && (
            <div className="flex flex-col gap-1.5" role="group" aria-label="Simpler versions">
              {offered.map(({ level, name }) => {
                const chosen = !!model.original && model.triangles === level.triangles
                return (
                  <button
                    key={name}
                    type="button"
                    className={cn(plainButton, 'flex w-full items-center justify-between gap-3')}
                    aria-pressed={chosen}
                    disabled={!!busy || chosen}
                    onClick={() => pick(level)}
                  >
                    <span>{name}</span>
                    <span className="tabular-nums">
                      {chosen ? 'In use' : `${thousands(level.triangles)} triangles`}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
          {error && <p className="text-danger text-xs leading-snug">{error}</p>}
          <p className={note}>
            Faces that can not be seen from outside go first, then each surface is made simpler, and any that would
            leave a hole keeps more detail. Every piece of the model changes. Light suits most furniture.
          </p>
          <AlertDialog open={confirming} onOpenChange={next => !next && setConfirming(false)}>
            <AlertDialogHeader>
              <AlertDialogTitle>Keep the simplified shape?</AlertDialogTitle>
              <AlertDialogDescription>
                {model.original
                  ? `The original ${thousands(model.original.triangles)} triangles are let go, and the model stays at ${thousands(model.triangles)}. To get the full detail back after that, import the file again.`
                  : ''}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setConfirming(false)}>Not yet</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  onUpdateModel(id, { original: undefined })
                  setConfirming(false)
                }}
              >
                Keep simplified
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialog>
        </>
      ) : (
        <p className={note}>
          Its shape is read from {model.url ?? 'a file'}, not kept in the card, so it is simplified in a 3D program,
          like Blender's Decimate, and saved over that file.
        </p>
      )}
    </div>
  )
}
