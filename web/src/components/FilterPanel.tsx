import { RotateCcw } from 'lucide-react'
import { activeFilters, DEFAULT_FILTERS, type Filters, type TypeFilter } from '../lib/filter'
import { cx } from '../lib/cx'
import { PlacePicker } from './PlacePicker'

const TYPES: { id: TypeFilter; label: string }[] = [
  { id: 'all', label: 'All roles' },
  { id: 'full_time', label: 'Full-time' },
  { id: 'internship', label: 'Internship' },
  { id: 'new_grad', label: 'New grad' },
]
const PLACES = ['India', 'Bengaluru', 'Hyderabad', 'Pune', 'Mumbai', 'Delhi', 'Gurugram', 'Chennai', 'Remote']

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0 border-t border-line px-4 py-4 first:border-t-0">
      <legend className="sr-only">{title}</legend>
      <p className="mb-2.5 text-[11px] font-semibold tracking-wider text-faint uppercase" aria-hidden>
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

export function FilterPanel({ value, onChange, typeCounts }: { value: Filters; onChange: (f: Filters) => void; typeCounts: Record<string, number> }) {
  const set = (patch: Partial<Filters>) => onChange({ ...value, ...patch })
  const changed = activeFilters(value) > 0
  const total = Object.values(typeCounts).reduce((a, b) => a + b, 0)

  return (
    <div>
      <Section title="Role type">
        <div className="space-y-0.5">
          {TYPES.map((t) => {
            const on = value.type === t.id
            const n = t.id === 'all' ? total : (typeCounts[t.id] ?? 0)
            return (
              <label key={t.id} className={cx('flex h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors', on ? 'bg-subtle font-semibold text-ink' : 'text-ink-2 hover:bg-subtle/70')}>
                <input type="radio" name="type" checked={on} onChange={() => set({ type: t.id })} className="size-4 accent-[#0a0a0a]" />
                <span className="flex-1">{t.label}</span>
                <span className="text-xs text-muted tabular-nums">{n}</span>
              </label>
            )
          })}
        </div>
      </Section>

      <Section title="Places (pick any)">
        <PlacePicker value={value.places} onChange={(places) => set({ places })} common={PLACES} />
      </Section>

      <Section title="More">
        <div className="space-y-3">
          <Switch label="Remote only" on={value.remoteOnly} onChange={(remoteOnly) => set({ remoteOnly })} />
          <Switch label="Y Combinator companies" on={value.yc} onChange={(yc) => set({ yc })} />
        </div>
      </Section>

      {changed && (
        <div className="border-t border-line px-4 py-3">
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_FILTERS, query: value.query, section: value.section, hours: value.hours, show: value.show })}
            className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink"
          >
            <RotateCcw className="size-3.5" aria-hidden /> Reset filters
          </button>
        </div>
      )}
    </div>
  )
}
