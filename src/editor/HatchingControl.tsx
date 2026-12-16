import { ResetButton, Slider } from '#/editor/panel.tsx'
import { field, row } from '#/editor/look.ts'
import { cn } from '#/lib/utils.ts'
import { WIDEST_SPACING } from '#/scene/hatch.ts'
import type { Hatching } from '#/types.ts'

// The hatching of one surface in a line drawing, set by hand or left to
// follow how dark it is: which lines are drawn, and how far apart.

// The hatchings to pick from, by how many directions of line they have.
const HATCH_LINES = ['None', 'Upright', 'Upright and diagonal', 'Crosshatch', 'Crosshatch and upright']
const DEFAULT_SPACING = 5

export default function HatchingControl({
  label,
  value,
  onChange,
}: {
  label: string
  value: Hatching | undefined
  // Undefined to leave it to how dark the surface is.
  onChange: (next: Hatching | undefined) => void
}) {
  const apart = value?.spacing ?? DEFAULT_SPACING
  return (
    <div className="flex flex-col gap-1.5">
      <label className={cn(row, 'grid-cols-[96px_1fr_24px] capitalize')}>
        {label}
        <select
          aria-label={`${label} hatching lines`}
          className={cn(field, 'normal-case')}
          value={value ? String(value.lines) : 'auto'}
          onChange={e =>
            onChange(e.target.value === 'auto' ? undefined : { lines: Number(e.target.value), spacing: apart })
          }
        >
          <option value="auto">Auto, by how dark</option>
          {HATCH_LINES.map((name, lines) => (
            <option key={name} value={lines}>
              {name}
            </option>
          ))}
        </select>
        <ResetButton label={`${label} hatching`} changed={!!value} onReset={() => onChange(undefined)} />
      </label>
      {value && value.lines > 0 && (
        <label className={cn(row, 'grid-cols-[96px_1fr_56px_24px]')}>
          <span className="text-label-2 pl-3">Spacing</span>
          <Slider
            min={2}
            max={WIDEST_SPACING}
            step={0.5}
            aria-label={`${label} hatching spacing`}
            value={apart}
            onChange={e => onChange({ ...value, spacing: Number(e.target.value) })}
          />
          <span className="text-label-2 text-right text-xs tabular-nums">{apart} px</span>
          <span />
        </label>
      )}
    </div>
  )
}
