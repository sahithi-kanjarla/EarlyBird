import { MapPin, RotateCcw, X } from 'lucide-react'
import { activeFilters, DEFAULT_FILTERS, type Filters, type TypeFilter } from '../lib/filter'
import { cx } from '../lib/cx'

const TYPES: { id: TypeFilter; label: string }[] = [
  { id: 'all', label: 'All roles' },
  { id: 'full_time', label: 'Full-time' },
  { id: 'internship', label: 'Internship' },
  { id: 'new_grad', label: 'New grad' },
]
const PLACES = ['India', 'Bengaluru', 'Hyderabad', 'Pune', 'Remote']

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="border-t border-line px-4 py-4 first:border-t-0">
      <legend className="sr-only">{title}</legend>
      <p className="mb-2.5 text-[11px] font-semibold tracking-wider text-faint uppercase" aria-hidden>
        {title}
      </p>
      {children}
    </fieldset>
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

      <Section title="Location">
        <label className="relative block">
          <span className="sr-only">City or country</span>
          <MapPin className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <input
            value={value.location}
            onChange={(e) => set({ location: e.target.value })}
            placeholder="City or country"
            className="h-9 w-full rounded-lg border border-line bg-surface pr-8 pl-9 text-sm placeholder:text-faint focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none"
          />
          {value.location && (
            <button type="button" onClick={() => set({ location: '' })} aria-label="Clear location" className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-faint hover:text-ink">
              <X className="size-3.5" />
            </button>
          )}
        </label>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {PLACES.map((p) => {
            const on = value.location.toLowerCase() === p.toLowerCase()
            return (
              <button
                key={p}
                type="button"
                aria-pressed={on}
                onClick={() => set({ location: on ? '' : p })}
                className={cx(
                  'h-7 rounded-md border px-2.5 text-xs font-medium transition-colors',
                  on ? 'border-brand bg-brand text-white' : 'border-line text-ink-2 hover:border-line-strong hover:bg-subtle',
                )}
              >
                {p}
              </button>
            )
          })}
        </div>
      </Section>

      <Section title="Work mode">
        <label className="flex cursor-pointer items-center justify-between gap-3 px-0.5 text-sm text-ink-2">
          Remote only
          <span className="relative inline-flex">
            <input type="checkbox" role="switch" checked={value.remoteOnly} onChange={(e) => set({ remoteOnly: e.target.checked })} className="peer sr-only" />
            <span className="h-5 w-9 rounded-full bg-line-strong transition-colors peer-checked:bg-brand peer-focus-visible:ring-2 peer-focus-visible:ring-brand" />
            <span className="absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4" />
          </span>
        </label>
      </Section>

      {changed && (
        <div className="border-t border-line px-4 py-3">
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_FILTERS, query: value.query, hours: value.hours, show: value.show })}
            className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink"
          >
            <RotateCcw className="size-3.5" aria-hidden /> Reset filters
          </button>
        </div>
      )}
    </div>
  )
}
