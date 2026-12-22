import { ThumbsDown, Undo2 } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { cx } from '../lib/cx'
import { sinceLabel } from '../lib/fresh'
import { salaryText } from '../lib/labels'
import { REASON_LABEL, type NotForMeItem, type NotForMeStore, type Reason } from '../lib/notForMe'
import type { Job } from '../types'
import { Badge, Card } from './ui'

const REASONS: Reason[] = ['role', 'company', 'place', 'senior', 'pay']

/** "Not for me": one tap asks why, and the reason moves similar jobs down (lib/notForMe.ts). */
export function NotForMe({ job, name, onPick, className, up = false }: { job: Job; name: string; onPick: (reason: Reason | null) => void; className?: string; up?: boolean }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    box.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus()
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation() // close this menu, not the job panel behind it
        setOpen(false)
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const all = [...(box.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]') ?? [])]
        const at = all.indexOf(document.activeElement as HTMLButtonElement)
        all[(at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
      }
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])
  const hint: Partial<Record<Reason, string>> = { company: name, place: job.locations[0]?.split(',')[0], pay: salaryText(job) ?? 'not stated here' }
  const item = 'flex w-full items-baseline justify-between gap-3 rounded-md px-2.5 py-1.5 text-left text-[13px] font-medium text-ink-2 hover:bg-subtle focus:bg-subtle focus:outline-none'
  const pick = (reason: Reason | null) => {
    setOpen(false)
    onPick(reason)
  }
  return (
    <div ref={box} className={cx('relative', open && 'z-30')}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label="Not for me" title="Not for me" className={className}>
        <ThumbsDown className="size-4" />
      </button>
      {open && (
        <div id={id} role="menu" aria-label={`Why is ${job.title} not for you?`} className={cx('absolute right-0 w-60 rounded-xl border border-line bg-surface p-1.5 shadow-pop', up ? 'bottom-full mb-2' : 'top-full mt-1')}>
          <p className="px-2.5 pt-1 pb-1.5 text-xs text-muted">Why not? Similar jobs will rank lower.</p>
          {REASONS.map((r) => (
            <button key={r} type="button" role="menuitem" onClick={() => pick(r)} className={item}>
              {REASON_LABEL[r]}
              {hint[r] && <span className="truncate text-xs font-normal text-muted">{hint[r]}</span>}
            </button>
          ))}
          <button type="button" role="menuitem" onClick={() => pick(null)} className={cx(item, 'mt-1 border-t border-line text-muted')}>
            Just hide it
          </button>
        </div>
      )}
    </div>
  )
}

/** Right after a "no": what happened, and a way back. */
export function UndoToast({ item, onUndo, onClose }: { item: NotForMeItem; onUndo: () => void; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 8000)
    return () => clearTimeout(t)
  }, [item, onClose])
  return (
    <div role="status" className="fixed inset-x-4 bottom-4 z-[60] mx-auto flex max-w-md items-center justify-between gap-4 rounded-xl bg-ink px-4 py-3 text-sm text-white shadow-pop">
      <span className="min-w-0 truncate">
        {item.reason === 'company' ? `No more jobs from ${item.company}` : `Hidden: ${item.title}`}
        {item.reason && item.reason !== 'company' && ` (${REASON_LABEL[item.reason].toLowerCase()})`}
      </span>
      <button type="button" onClick={onUndo} className="inline-flex shrink-0 items-center gap-1 font-semibold underline-offset-2 hover:underline">
        <Undo2 className="size-4" aria-hidden /> Undo
      </button>
    </div>
  )
}

/** Every job the user said no to, with its reason. Taking one back takes its effect away. */
export function NotForMeList({ store, now }: { store: NotForMeStore; now: Date }) {
  if (!store.items.length) return null
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-5 py-3 text-sm text-muted">
        <p>
          <span className="font-semibold text-ink">{store.items.length}</span> not for you. Bring one back to undo its effect on the ranking.
        </p>
        <button type="button" onClick={store.clear} className="text-[13px] font-semibold text-brand hover:underline">
          Bring all back
        </button>
      </div>
      <ul className="max-h-80 divide-y divide-line overflow-y-auto">
        {store.items.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
            <div className="min-w-0 text-sm">
              <p className="truncate font-medium text-ink-2">{i.title}</p>
              <p className="truncate text-xs text-muted">
                {i.company} · {sinceLabel(i.at, now)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {i.reason && <Badge tone="outline">{REASON_LABEL[i.reason]}</Badge>}
              <button type="button" onClick={() => store.remove(i.id)} className="h-8 rounded-lg border border-line px-2.5 text-[13px] font-medium text-ink-2 hover:bg-subtle">
                Undo
              </button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}
