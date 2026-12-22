import { Check, Copy, Mail, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { cx } from '../lib/cx'
import { useDaily, type DailyItem, type DailySources } from '../lib/daily'
import { markFollowedUp } from '../lib/tracker'
import type { PageProps } from '../pages/types'
import { CompanyLogo } from './CompanyLogo'
import { Badge, Card, CardHeader } from './ui'

const KIND = { followup: 'Follow-up', job: 'New job', startup: 'Small startup', opportunity: 'Opportunity' }

function Draft({ item }: { item: DailyItem }) {
  const [text, setText] = useState(item.draft!)
  const [copied, setCopied] = useState(false)
  return (
    <div className="mt-3 space-y-2">
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={13} aria-label={`Draft message: ${item.title}`} className="w-full rounded-lg border border-line bg-surface p-3 text-sm text-ink-2 focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none" />
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-semibold text-ink hover:bg-subtle">
          <Copy className="size-3.5" aria-hidden /> {copied ? 'Copied' : 'Copy'}
        </button>
        <span className="text-xs text-muted">Fill in the [brackets] before you send it.</span>
      </div>
    </div>
  )
}

function Row({ item, done, onTick, onSkip, onOpen }: { item: DailyItem; done: boolean; onTick: () => void; onSkip: () => void; onOpen?: () => void }) {
  const [open, setOpen] = useState(false)
  const title = cx('text-left text-[15px] leading-snug font-semibold [overflow-wrap:anywhere]', done ? 'text-muted line-through' : 'text-ink hover:underline')
  return (
    <li className="border-t border-line px-5 py-3.5">
      <div className="flex items-start gap-3">
        <button
          type="button"
          role="checkbox"
          aria-checked={done}
          aria-label={`Done: ${item.title}`}
          onClick={onTick}
          className={cx('mt-1 grid size-6 shrink-0 place-items-center rounded-md border transition-colors', done ? 'border-ink bg-ink text-white' : 'border-line-strong bg-surface text-transparent hover:border-ink')}
        >
          <Check className="size-4" aria-hidden />
        </button>
        {item.company && (
          <span className={cx('mt-0.5 hidden sm:block', done && 'opacity-50')}>
            <CompanyLogo id={item.company.id} name={item.company.name} size="sm" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          {onOpen ? (
            <button type="button" onClick={onOpen} className={title}>
              {item.title}
            </button>
          ) : item.href ? (
            <a href={item.href} target="_blank" rel="noreferrer" className={title}>
              {item.title}
            </a>
          ) : (
            <p className={cx(title, 'no-underline!')}>{item.title}</p>
          )}
          <p className="mt-0.5 line-clamp-2 text-[13px] text-muted">{item.sub}</p>
          {item.draft && !done && (
            <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-1.5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink hover:underline">
              <Mail className="size-3.5" aria-hidden /> {open ? 'Hide the draft' : 'Draft message'}
            </button>
          )}
          {open && item.draft && !done && <Draft item={item} />}
        </div>
        <span className="hidden sm:block">
          <Badge tone="outline">{KIND[item.kind]}</Badge>
        </span>
        {!done && (
          <button type="button" onClick={onSkip} aria-label={`Skip: ${item.title}`} title="Skip, don't show again" className="grid size-8 shrink-0 place-items-center rounded-lg text-faint hover:bg-subtle hover:text-ink">
            <X className="size-4" aria-hidden />
          </button>
        )}
      </div>
    </li>
  )
}

/** About five things to do today. Ticked and skipped ones don't come back. */
export function DailyCard({ feed, now, hidden, openJob, profile, scored, startups, opportunities, tracker }: PageProps) {
  if (!profile || startups.status === 'loading' || opportunities.status === 'loading') return null
  const real = <T,>(s: { status: string; sample?: boolean; data?: T }) => (s.status === 'ready' && !s.sample ? s.data : undefined)
  return (
    <Daily
      {...{ feed, now, openJob, profile, scored, tracker }}
      hidden={hidden.items}
      startups={real(startups)?.startups}
      opportunities={real(opportunities)?.items}
    />
  )
}

const NONE: never[] = []
type Props = Pick<PageProps, 'openJob' | 'tracker'> & Omit<DailySources, 'tracker' | 'startups' | 'opportunities'> & Partial<Pick<DailySources, 'startups' | 'opportunities'>>

function Daily({ feed, now, hidden, openJob, profile, scored, startups = NONE, opportunities = NONE, tracker }: Props) {
  const sources = useMemo(() => ({ feed, now, hidden, profile, scored, startups, opportunities, tracker: tracker.data }), [feed, now, hidden, profile, scored, startups, opportunities, tracker.data])
  const { today, tick, skip } = useDaily(sources)
  const finished = today.picks.filter((p) => today.done.includes(p.key)).length
  if (!today.picks.length) return null
  const all = finished === today.picks.length
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Today for you"
        sub={all ? 'All done for today. New ones tomorrow.' : 'A few things worth doing today, picked from your profile.'}
        action={
          <span className="text-[13px] font-medium text-muted tabular-nums" role="status">
            {finished} of {today.picks.length} done
          </span>
        }
      />
      <ul>
        {today.picks.map((item) => {
          const job = item.jobId ? feed.jobs.find((j) => j.id === item.jobId) : undefined
          return (
            <Row
              key={item.key}
              item={item}
              done={today.done.includes(item.key)}
              onTick={() => {
                if (item.trackedId && !today.done.includes(item.key)) tracker.update((t) => markFollowedUp(t, item.trackedId!, new Date()))
                tick(item.key)
              }}
              onSkip={() => skip(item.key)}
              onOpen={job ? () => openJob(job) : undefined}
            />
          )
        })}
      </ul>
    </Card>
  )
}
