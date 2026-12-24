import { Check, ChevronRight, Copy, Mail, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { cx } from '../lib/cx'
import { useDaily, type DailyItem, type DailySources } from '../lib/daily'
import { readLink } from '../lib/inbox'
import { markFollowedUp } from '../lib/tracker'
import type { PageProps } from '../pages/types'
import { InboxCard } from './InboxCard'
import { Widget } from './Widget'

function Draft({ item }: { item: DailyItem }) {
  const [text, setText] = useState(item.draft!)
  const [copied, setCopied] = useState(false)
  return (
    <div className="mt-3 space-y-2">
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={11} aria-label={`Draft message: ${item.title}`} className="w-full rounded-lg border border-line bg-surface p-3 text-sm text-ink-2 focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none" />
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
  const title = cx('text-left text-sm leading-snug font-semibold [overflow-wrap:anywhere]', done ? 'text-muted line-through' : 'text-ink hover:underline')
  return (
    <li className="border-t border-line px-5 py-3 first:border-t-0">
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
        {!done && (
          <button type="button" onClick={onSkip} aria-label={`Skip: ${item.title}`} title="Skip, don't show again" className="grid size-8 shrink-0 place-items-center rounded-lg text-faint hover:bg-subtle hover:text-ink">
            <X className="size-4" aria-hidden />
          </button>
        )}
      </div>
    </li>
  )
}

/** The Overview's "To do today": emails to sort, follow-ups, saved jobs and one startup. */
export function DailyCard({ feed, now, openJob, profile, startups, tracker, className }: Pick<PageProps, 'feed' | 'now' | 'openJob' | 'profile' | 'startups' | 'tracker'> & { className?: string }) {
  const list = startups.status === 'ready' && !startups.sample ? startups.data.startups : NONE
  const sources = useMemo<DailySources>(() => ({ feed, now, profile, startups: list, tracker: tracker.data }), [feed, now, profile, list, tracker.data])
  const { today, tick, skip } = useDaily(sources)
  const finished = today.picks.filter((p) => today.done.includes(p.key)).length
  const total = today.picks.length
  const mail = !!readLink()
  return (
    <Widget
      title="To do today"
      sub={total ? (finished === total ? 'All done for today' : `${finished} of ${total} done`) : undefined}
      href="#/tracker"
      more="Open your tracker"
      className={className}
    >
      <InboxCard tracker={tracker} />
      {total > 0 && (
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
      )}
      <Hints started={Object.keys(tracker.data.items).length > 0} profile={!!profile} mail={mail} />
    </Widget>
  )
}

/** For someone starting out: how this list fills up. Each line goes once it is done. */
function Hints({ profile, started, mail }: { profile: boolean; started: boolean; mail: boolean }) {
  const steps = [
    !profile && { href: '#/profile', title: 'Say what job you want', text: 'Role, city and skills. Takes a minute.' },
    !started && { href: '#/jobs', title: 'Save a job you like', text: 'It waits here until you apply. Then we remind you to follow up.' },
    started && !mail && { href: '#/profile', title: 'Connect Gmail (optional)', text: 'Replies from companies then show up here.' },
  ].filter((x) => !!x)
  if (!steps.length) return null
  return (
    <ul>
      {steps.map((s) => (
        <li key={s.title} className="border-t border-line first:border-t-0">
          <a href={s.href} className="group flex items-center gap-3 px-5 py-3 hover:bg-subtle/60 focus-visible:-outline-offset-2">
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-ink">{s.title}</span>
              <span className="block text-[13px] text-muted">{s.text}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted group-hover:text-ink" aria-hidden />
          </a>
        </li>
      ))}
    </ul>
  )
}

const NONE: never[] = []
