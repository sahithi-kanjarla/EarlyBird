import { MapPin, Search, X } from 'lucide-react'
import { DEFAULT_FILTERS, type Filters, type TypeFilter, type Window } from '../lib/filter'

const TYPES: { id: TypeFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'full_time', label: 'Full-time' },
  { id: 'internship', label: 'Internship' },
  { id: 'new_grad', label: 'New grad' },
]
const WINDOWS: { id: Window; label: string }[] = [
  { id: 24, label: '24h' },
  { id: 48, label: '48h' },
  { id: 168, label: '7 days' },
]

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={`rounded-full border px-3 py-1 text-sm transition-colors ${
        on ? 'border-ink bg-ink text-white' : 'border-mist bg-card text-slate hover:border-slate/40 hover:text-ink'
      }`}
    >
      {children}
    </button>
  )
}

export function FilterBar({ value, onChange }: { value: Filters; onChange: (f: Filters) => void }) {
  const set = (patch: Partial<Filters>) => onChange({ ...value, ...patch })
  const changed = JSON.stringify(value) !== JSON.stringify(DEFAULT_FILTERS)
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="relative flex-1">
          <span className="sr-only">Search roles or companies</span>
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" aria-hidden />
          <input
            value={value.query}
            onChange={(e) => set({ query: e.target.value })}
            placeholder="Backend, design, Razorpay"
            className="h-10 w-full rounded-lg border border-mist bg-card pr-3 pl-9 text-[15px] placeholder:text-slate/70 focus:border-sky focus:outline-none"
          />
        </label>
        <label className="relative sm:w-60">
          <span className="sr-only">Location</span>
          <MapPin className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" aria-hidden />
          <input
            value={value.location}
            onChange={(e) => set({ location: e.target.value })}
            placeholder="India, Hyderabad, London"
            className="h-10 w-full rounded-lg border border-mist bg-card pr-3 pl-9 text-[15px] placeholder:text-slate/70 focus:border-sky focus:outline-none"
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {TYPES.map((t) => (
          <Chip key={t.id} on={value.type === t.id} onClick={() => set({ type: t.id })}>
            {t.label}
          </Chip>
        ))}
        <span className="mx-1 h-5 w-px bg-mist" aria-hidden />
        <Chip on={value.remoteOnly} onClick={() => set({ remoteOnly: !value.remoteOnly })}>
          Remote only
        </Chip>
        <span className="mx-1 h-5 w-px bg-mist" aria-hidden />
        {WINDOWS.map((w) => (
          <Chip key={w.id} on={value.hours === w.id} onClick={() => set({ hours: w.id })}>
            {w.label}
          </Chip>
        ))}
        {changed && (
          <button
            onClick={() => onChange({ ...DEFAULT_FILTERS, show: value.show })}
            className="ml-auto inline-flex items-center gap-1 text-sm text-slate hover:text-ink"
          >
            <X className="size-3.5" aria-hidden /> Clear filters
          </button>
        )}
      </div>
    </div>
  )
}
