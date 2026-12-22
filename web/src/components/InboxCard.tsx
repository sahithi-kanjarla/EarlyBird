import { Inbox } from 'lucide-react'
import { useState } from 'react'
import { acceptPending, ignorePending, MAIL_LABEL } from '../lib/inbox'
import type { Pending, TrackerStore } from '../lib/tracker'
import { Card, CardHeader } from './ui'

const WHY: Record<Pending['why'], string> = {
  unclear: 'Not sure which company this is from',
  several: 'You track more than one job here',
  'not tracked': 'Not in your tracker yet',
}

function Row({ p, tracker }: { p: Pending; tracker: TrackerStore }) {
  const items = Object.values(tracker.data.items)
  const options = p.matches.length ? items.filter((i) => p.matches.includes(i.id)) : items
  const [target, setTarget] = useState(p.matches[0] ?? '')
  const e = p.event
  return (
    <li className="min-w-0 rounded-lg px-3 py-2">
      <p className="text-sm font-medium text-ink-2">
        {MAIL_LABEL[e.stage]}
        {e.company ? ` · ${e.company}` : ''}
        {e.role ? ` · ${e.role}` : ''}
      </p>
      <p className="line-clamp-2 text-xs break-words text-muted">
        <a href={e.link} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
          “{e.subject}”
        </a>{' '}
        · {new Date(e.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · {WHY[p.why]}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px]">
        <label className="sr-only" htmlFor={`inbox-${e.id}`}>
          Which job is this email about?
        </label>
        <select
          id={`inbox-${e.id}`}
          value={target}
          onChange={(x) => setTarget(x.target.value)}
          className="h-8 max-w-[14rem] rounded-md border border-line bg-surface px-2"
        >
          <option value="">New card</option>
          {options.map((i) => (
            <option key={i.id} value={i.id}>
              {i.title} · {i.company}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => tracker.update((t) => acceptPending(t, e.id, target || null))}
          className="h-8 rounded-md bg-brand px-3 font-semibold text-white"
        >
          Accept
        </button>
        <button
          type="button"
          onClick={() => tracker.update((t) => ignorePending(t, e.id))}
          className="h-8 rounded-md px-2 font-medium text-muted hover:text-ink"
        >
          Ignore
        </button>
      </div>
    </li>
  )
}

/** Gmail events the rules weren't sure about. */
export function InboxCard({ tracker }: { tracker: TrackerStore }) {
  const pending = tracker.data.inbox ?? []
  if (!pending.length) return null
  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader
        title="From your inbox"
        sub={`${pending.length} hiring email${pending.length > 1 ? 's' : ''} to check`}
        action={<Inbox className="size-4 text-muted" aria-hidden />}
      />
      <ul className="px-2 pb-3">
        {pending.slice(0, 5).map((p) => (
          <Row key={p.event.id} p={p} tracker={tracker} />
        ))}
      </ul>
    </Card>
  )
}
