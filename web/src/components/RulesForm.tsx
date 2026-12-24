import { ArrowDown, ArrowUp } from 'lucide-react'
import { useState } from 'react'
import type { Bank, BankEntry } from '../lib/byok'
import { cx } from '../lib/cx'
import { loadRules, NO_RULES, saveRules, SECTION_LABEL, type ResumeRules, type Section } from '../lib/resumeRules'

const nameOf = (e: BankEntry) => e.title ?? [e.role, e.org].filter(Boolean).join(' at ')
type Use = 'auto' | 'always' | 'never'

/** Switches for every resume. They only choose, order or leave out the user's own lines. */
export function RulesForm({ bank, onSave }: { bank: Bank; onSave: () => void }) {
  const [r, setR] = useState<ResumeRules>(loadRules)
  const [dirty, setDirty] = useState(false)
  const change = (next: ResumeRules) => (setR(next), setDirty(true))
  const use = (id: string): Use => (r.always.includes(id) ? 'always' : r.never.includes(id) ? 'never' : 'auto')
  const setUse = (id: string, u: Use) => change({ ...r, always: [...r.always.filter((x) => x !== id), ...(u === 'always' ? [id] : [])], never: [...r.never.filter((x) => x !== id), ...(u === 'never' ? [id] : [])] })
  const move = (s: Section, by: number) => {
    const order = [...r.order]
    const i = order.indexOf(s)
    ;[order[i], order[i + by]] = [order[i + by], order[i]]
    change({ ...r, order })
  }
  const small = 'grid size-8 place-items-center rounded-lg text-muted hover:bg-subtle hover:text-ink disabled:opacity-30'
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-muted">Used for every resume you make. They only choose from your own lines, and never add anything.</p>
      <fieldset>
        <legend className="text-sm font-semibold text-ink">Projects and jobs</legend>
        <ul className="mt-1 divide-y divide-line">
          {[...(bank.projects ?? []), ...(bank.experience ?? [])].map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 py-1.5">
              <span className="min-w-0 text-sm break-words text-ink-2">{nameOf(e)}</span>
              <select aria-label={`Use ${nameOf(e)}`} value={use(e.id)} onChange={(x) => setUse(e.id, x.target.value as Use)} className="h-8 shrink-0 rounded-lg border border-line bg-surface px-2 text-[13px]">
                <option value="auto">When it fits</option>
                <option value="always">Always</option>
                <option value="never">Never</option>
              </select>
            </li>
          ))}
        </ul>
      </fieldset>
      <fieldset>
        <legend className="text-sm font-semibold text-ink">Sections, top to bottom</legend>
        <ul className="mt-1 divide-y divide-line">
          {r.order.map((s, i) => {
            const on = !r.hide.includes(s)
            return (
              <li key={s} className="flex items-center gap-1 py-1">
                <label className={cx('flex min-w-0 flex-1 items-center gap-2 text-sm', on ? 'text-ink-2' : 'text-faint line-through')}>
                  <input type="checkbox" checked={on} onChange={() => change({ ...r, hide: on ? [...r.hide, s] : r.hide.filter((x) => x !== s) })} className="size-4 accent-[#0a0a0a]" />
                  {SECTION_LABEL[s]}
                </label>
                <button type="button" disabled={!i} onClick={() => move(s, -1)} aria-label={`Move ${SECTION_LABEL[s]} up`} className={small}>
                  <ArrowUp className="size-4" aria-hidden />
                </button>
                <button type="button" disabled={i === r.order.length - 1} onClick={() => move(s, 1)} aria-label={`Move ${SECTION_LABEL[s]} down`} className={small}>
                  <ArrowDown className="size-4" aria-hidden />
                </button>
              </li>
            )
          })}
        </ul>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={!dirty} onClick={() => (saveRules(r), setDirty(false), onSave())} className="inline-flex h-9 items-center rounded-lg bg-brand px-3.5 text-sm font-semibold text-white hover:bg-[#27272a] disabled:opacity-50">
          Save rules
        </button>
        <button type="button" onClick={() => change(NO_RULES)} className="text-sm font-medium text-muted underline">
          Clear all
        </button>
      </div>
    </div>
  )
}
