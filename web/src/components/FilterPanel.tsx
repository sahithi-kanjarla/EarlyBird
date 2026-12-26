import { RotateCcw } from 'lucide-react'
import { activeFilters, DEFAULT_FILTERS, type Filters, type Section, type TypeFilter } from '../lib/filter'
import { useId } from 'react'
import { cx } from '../lib/cx'
import { PlacePicker } from './PlacePicker'

const TYPES: { id: TypeFilter; label: string }[] = [
  { id: 'all', label: 'Any' },
  { id: 'full_time', label: 'Full-time' },
  { id: 'internship', label: 'Internship' },
  { id: 'new_grad', label: 'New graduate' },
]
const KINDS: { id: Section; label: string; sub?: string }[] = [
  { id: 'all', label: 'Any' },
  { id: 'product', label: 'Product', sub: 'sells its own product' },
  { id: 'service', label: 'Service', sub: 'IT services, consulting' },
  { id: 'unknown', label: 'Not sure' },
]
const PLACES = ['India', 'Bengaluru', 'Hyderabad', 'Pune', 'Mumbai', 'Delhi', 'Gurugram', 'Chennai', 'Remote']

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0 border-t border-line px-4 py-4 first:border-t-0">
      <legend className="sr-only">{title}</legend>
      <p className="mb-2.5 text-[13px] font-semibold text-ink" aria-hidden>
        {title}
      </p>
      {children}
    </fieldset>
  )
}

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 px-0.5 text-sm text-ink-2">
      {label}
      <span className="relative inline-flex">
        <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
        <span className="h-5 w-9 rounded-full bg-line-strong transition-colors peer-checked:bg-brand peer-focus-visible:ring-2 peer-focus-visible:ring-brand" />
        <span className="absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4" />
      </span>
    </label>
  )
}

/** One choice of several, with how many jobs each leaves. */
function Choice<T extends string>({ name, options, value, counts, onChange }: { name: string; options: { id: T; label: string; sub?: string }[]; value: T; counts: Partial<Record<T, number>>; onChange: (v: T) => void }) {
  return (
    <div className="space-y-0.5">
      {options.map((o) => {
        const on = value === o.id
        return (
          <label key={o.id} className={cx('flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1 text-sm transition-colors', on ? 'bg-subtle font-semibold text-ink' : 'text-ink-2 hover:bg-subtle/70')}>
            <input type="radio" name={name} checked={on} onChange={() => onChange(o.id)} className="size-4 shrink-0 accent-[#0a0a0a]" />
            <span className="flex-1">
              {o.label}
              {o.sub && <span className="block text-xs font-normal text-muted">{o.sub}</span>}
            </span>
            <span className="text-xs font-normal text-muted tabular-nums">{counts[o.id] ?? 0}</span>
          </label>
        )
      })}
    </div>
  )
}

export function FilterPanel({ value, onChange, typeCounts, kindCounts }: { value: Filters; onChange: (f: Filters) => void; typeCounts: Partial<Record<TypeFilter, number>>; kindCounts: Partial<Record<Section, number>> }) {
  const set = (patch: Partial<Filters>) => onChange({ ...value, ...patch })
  const changed = activeFilters(value) > 0
  const id = useId() // the panel is on the page twice: beside the list, and in the phone sheet
  return (
    <div>
      <Group title="Kind of job">
        <Choice name={`${id}type`} options={TYPES} value={value.type} counts={typeCounts} onChange={(type) => set({ type })} />
      </Group>

      <Group title="Place">
        <PlacePicker value={value.places} onChange={(places) => set({ places })} common={PLACES} />
      </Group>

      <Group title="Kind of company">
        <Choice name={`${id}kind`} options={KINDS} value={value.section} counts={kindCounts} onChange={(section) => set({ section })} />
      </Group>

      <Group title="More">
        <div className="space-y-3">
          <Switch label="Can be filled for me" on={value.fillable} onChange={(fillable) => set({ fillable })} />
          <Switch label="Remote only" on={value.remoteOnly} onChange={(remoteOnly) => set({ remoteOnly })} />
          <Switch label="Y Combinator companies" on={value.yc} onChange={(yc) => set({ yc })} />
        </div>
      </Group>

      {changed && (
        <div className="border-t border-line px-4 py-3">
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_FILTERS, query: value.query, hours: value.hours, show: value.show })}
            className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink"
          >
            <RotateCcw className="size-3.5" aria-hidden /> Clear filters
          </button>
        </div>
      )}
    </div>
  )
}
