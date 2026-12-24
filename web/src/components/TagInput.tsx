import { Plus, X } from 'lucide-react'
import { useId, useState } from 'react'
import { cx } from '../lib/cx'

/** A list of short texts as removable chips. Enter or comma adds; suggestions add on click. */
export function TagInput({
  value,
  onChange,
  placeholder,
  suggestions = [],
  label,
}: {
  value: string[]
  onChange: (v: string[]) => void
  placeholder?: string
  suggestions?: string[]
  label: string
}) {
  const [text, setText] = useState('')
  const id = useId()
  const add = (raw: string) => {
    const items = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .filter((s) => !value.some((v) => v.toLowerCase() === s.toLowerCase()))
    if (items.length) onChange([...value, ...items])
    setText('')
  }
  const left = suggestions.filter((s) => !value.some((v) => v.toLowerCase() === s.toLowerCase()))
  return (
    <div>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-1.5 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15">
        {value.map((v) => (
          <span key={v} className="inline-flex h-7 items-center gap-1 rounded-md bg-subtle pr-1 pl-2.5 text-[13px] font-medium text-ink-2">
            {v}
            <button type="button" onClick={() => onChange(value.filter((x) => x !== v))} aria-label={`Remove ${v}`} className="grid size-5 place-items-center rounded text-faint hover:bg-surface hover:text-ink">
              <X className="size-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={text}
          onChange={(e) => (e.target.value.includes(',') ? add(e.target.value) : setText(e.target.value))} // phone keyboards send no key for a comma
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              add(text)
            } else if (e.key === 'Backspace' && !text && value.length) {
              onChange(value.slice(0, -1))
            }
          }}
          onBlur={() => text && add(text)}
          placeholder={value.length ? '' : placeholder}
          className="h-7 w-0 min-w-[8rem] flex-1 bg-transparent px-1 text-sm placeholder:text-faint focus:outline-none"
        />
      </div>
      {left.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {left.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onChange([...value, s])}
              className={cx('inline-flex h-7 items-center gap-1 rounded-md border border-dashed border-line-strong px-2 text-xs font-medium text-muted hover:border-ink hover:text-ink')}
            >
              <Plus className="size-3" aria-hidden /> {s}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
