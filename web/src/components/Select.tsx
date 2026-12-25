import { ChevronDown } from 'lucide-react'
import { cx } from '../lib/cx'

/** A small drop-down with its label inside: "Sort: Best match". Works with the phone's own picker. */
export function Select<T extends string | number>({ label, value, options, onChange, className }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; className?: string }) {
  return (
    <label className={cx('relative inline-flex h-10 max-w-full items-center rounded-lg border border-line-strong bg-surface text-[13px] focus-within:border-ink focus-within:ring-2 focus-within:ring-brand/15 hover:border-ink', className)}>
      <span className="shrink-0 pl-3 text-muted">{label}:</span>
      <select
        value={value}
        onChange={(e) => onChange(options.find((o) => String(o.id) === e.target.value)!.id)}
        className="h-full min-w-0 flex-1 cursor-pointer appearance-none truncate bg-transparent pr-8 pl-1.5 font-semibold text-ink outline-none"
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 size-4 text-muted" aria-hidden />
    </label>
  )
}
