import { cx } from '../lib/cx'
import { togglePlace } from '../lib/places'
import { TagInput } from './TagInput'

/** Pick any number of places: one tap for the common ones, or type others. */
export function PlacePicker({ value, onChange, common, inline = false }: { value: string[]; onChange: (v: string[]) => void; common: string[]; inline?: boolean }) {
  const has = (p: string) => value.some((v) => v.toLowerCase() === p.toLowerCase())
  const typed = value.filter((v) => !common.some((p) => p.toLowerCase() === v.toLowerCase()))
  const input = (
    <TagInput
      label="Add a city or country"
      placeholder="City or country, then Enter"
      value={typed}
      onChange={(v) => onChange([...value.filter((x) => !typed.includes(x)), ...v.filter((x) => !has(x) || typed.includes(x))])}
    />
  )
  return (
    <div className={cx(inline ? 'flex flex-wrap items-center gap-2' : 'space-y-2.5')}>
      <div role="group" aria-label="Places, pick any number" className="flex flex-wrap gap-1.5">
        {common.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={has(p)}
            onClick={() => onChange(togglePlace(value, p))}
            className={cx('h-8 rounded-md border px-2.5 text-xs font-medium transition-colors', has(p) ? 'border-brand bg-brand text-white' : 'border-line text-ink-2 hover:border-line-strong hover:bg-subtle')}
          >
            {p}
          </button>
        ))}
      </div>
      {inline ? <div className="w-full sm:w-64">{input}</div> : input}
    </div>
  )
}
