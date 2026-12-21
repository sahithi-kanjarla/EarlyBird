import type { ReactNode } from 'react'
import { hoursAgo } from '../lib/fresh'
import type { Job } from '../types'
import { cx } from '../lib/cx'

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cx('rounded-xl border border-line bg-surface shadow-card', className)}>{children}</section>
}

export function CardHeader({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        {sub && <p className="mt-0.5 text-[13px] text-muted">{sub}</p>}
      </div>
      {action}
    </header>
  )
}

type Tone = 'plain' | 'fresh' | 'leaf' | 'outline'
const TONES: Record<Tone, string> = {
  plain: 'bg-subtle text-ink-2',
  fresh: 'bg-fresh-soft text-fresh-ink',
  leaf: 'bg-leaf-soft text-leaf',
  outline: 'border border-line text-muted',
}

export function Badge({ tone = 'plain', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={cx('inline-flex h-[22px] items-center gap-1 rounded-md px-2 text-xs font-medium whitespace-nowrap', TONES[tone])}>
      {children}
    </span>
  )
}

/** How much of the 48-hour freshness window is left: a coral bar that shrinks as the job ages. */
export function FreshBar({ job, now, className }: { job: Job; now: Date; className?: string }) {
  const h = hoursAgo(job, now)
  const left = h === null ? 0 : Math.max(0, 1 - h / 48)
  return (
    <div className={cx('h-1 overflow-hidden rounded-full bg-line', className ?? 'w-16')} aria-hidden>
      <div className="bg-fresh-gradient h-full rounded-full" style={{ width: `${Math.round(left * 100)}%` }} />
    </div>
  )
}

// Muted, distinct tints for company initials. No orange or green: those mean "fresh" and "verified".
const AVATAR_TINTS = [
  'bg-[#e8eefc] text-[#3151a6]',
  'bg-[#efe9fb] text-[#5b3fa0]',
  'bg-[#e6f2f7] text-[#1f5f7a]',
  'bg-[#fbe9f0] text-[#9a2f5a]',
  'bg-[#eceff3] text-[#3c4a5e]',
  'bg-[#e9eafb] text-[#3d3f9c]',
]

function hash(s: string): number {
  let h = 0
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h
}

export function CompanyAvatar({ id, name, size = 'md' }: { id: string; name: string; size?: 'sm' | 'md' | 'lg' }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')
  const dims = { sm: 'size-7 text-[11px] rounded-md', md: 'size-10 text-[13px] rounded-lg', lg: 'size-12 text-base rounded-xl' }[size]
  return (
    <span className={cx('grid shrink-0 place-items-center font-semibold', dims, AVATAR_TINTS[hash(id) % AVATAR_TINTS.length])} aria-hidden>
      {initials}
    </span>
  )
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: { id: T; label: string }[]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg border border-line bg-subtle p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          aria-pressed={value === o.id}
          className={cx(
            'h-8 rounded-md px-3 text-[13px] font-medium transition-colors',
            value === o.id ? 'bg-surface text-ink shadow-card ring-1 ring-line' : 'text-muted hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-line bg-surface px-1.5 py-px font-sans text-[11px] font-medium text-faint">{children}</kbd>
  )
}
