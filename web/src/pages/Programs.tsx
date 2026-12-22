import { ArrowUpRight, SearchX } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyState, PageHeader } from '../components/Page'
import { Badge, Card } from '../components/ui'
import { cx } from '../lib/cx'
import { sinceLabel } from '../lib/fresh'
import {
  canEnter,
  closingSoon,
  daysLeft,
  fitReasons,
  GROUPS,
  isList,
  isNew,
  KIND_LABEL,
  nextDate,
  rankOpportunities,
  shortDate,
  statusAt,
  STATUS_LABEL,
  type Opportunity,
  type OpportunitiesState,
} from '../lib/opportunities'
import type { Profile } from '../lib/profile'

const PAGE = 24

/** "Apply by 13 Jan 2027 · 22 days left", "25 – 27 Jan 2027", "Opens 15 Mar 2027". */
function when(o: Opportunity, now: Date): string | null {
  const next = nextDate(o, now)
  if (next && o.deadline === next.at) {
    const left = daysLeft(o, now)
    const days = left === null || left > 30 ? '' : left <= 0 ? ' · today' : ` · ${left} ${left === 1 ? 'day' : 'days'} left`
    return `${next.label} ${shortDate(next.at)}${days}`
  }
  if (o.starts_at && (o.kind === 'hackathon' || o.kind === 'event' || o.kind === 'competition')) {
    return shortDate(o.starts_at) + (o.ends_at && shortDate(o.ends_at) !== shortDate(o.starts_at) ? ` to ${shortDate(o.ends_at)}` : '')
  }
  return next ? `${next.label} ${shortDate(next.at)}` : null
}

function Fact({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium text-faint">{label}</dt>
      <dd className={cx('text-[13px] [overflow-wrap:anywhere]', value ? 'text-ink-2' : 'text-muted')}>{value || 'Not stated'}</dd>
    </div>
  )
}

function OppCard({ o, now, profile }: { o: Opportunity; now: Date; profile: Profile | null }) {
  const status = statusAt(o, now)
  const reasons = fitReasons(o, profile)
  const list = isList(o)
  const undated = o.kind === 'course' || o.kind === 'issue' || o.kind === 'earn' || o.kind === 'community'
  return (
    <Card className="flex flex-col p-5">
      <div className="flex flex-wrap gap-1.5">
        {closingSoon(o, now) && <Badge tone="fresh">Closing soon</Badge>}
        {isNew(o, now) && <Badge tone="fresh">New</Badge>}
        <Badge tone="outline">{KIND_LABEL[o.kind]}</Badge>
        {status !== 'unknown' && !closingSoon(o, now) && o.kind !== 'issue' && <Badge tone="outline">{STATUS_LABEL[status]}</Badge>}
        {o.grad_ok === false && <Badge tone="outline">Not for graduates</Badge>}
      </div>
      <h3 className="mt-2.5 text-[15px] leading-snug font-semibold text-ink">
        <a href={o.url} target="_blank" rel="noreferrer" className="group inline-flex items-start gap-1 hover:underline">
          <span className="[overflow-wrap:anywhere]">{o.name}</span>
          <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-muted group-hover:text-ink" aria-hidden />
        </a>
      </h3>
      {o.org && <p className="mt-0.5 text-[13px] text-muted">{o.org}</p>}
      {o.what && <p className="mt-2 text-sm text-ink-2">{o.what}</p>}
      {list ? (
        <p className="mt-3 text-[13px] text-muted">A list to look through on its own site{o.cost ? `. ${o.cost}.` : '.'}</p>
      ) : (
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-line pt-3">
          <Fact label="Who can enter" value={o.who} />
          <Fact label="Deadline or dates" value={when(o, now) ?? (undated ? 'No deadline' : null)} />
          <Fact label="Cost" value={o.cost} />
          <Fact label="Pay or prize" value={o.pay ?? (o.tags.includes('paid') ? 'Paid, amount not stated' : null)} />
          <Fact label="Where" value={o.location || (o.tags.includes('online') || o.tags.includes('remote') ? 'Online' : null)} />
        </dl>
      )}
      {(!!o.milestones?.length || o.deadline_text) && (
        <details className="mt-3 text-xs text-muted">
          <summary className="cursor-pointer font-medium text-ink-2">{o.milestones?.length ? 'Key dates' : 'Where this date comes from'}</summary>
          {o.deadline_text && <p className="mt-1">The official page says: "{o.deadline_text}"</p>}
          <ul className="mt-1 space-y-0.5">
            {o.milestones?.map((m) => (
              <li key={m.label}>
                {m.label}: {m.at ? shortDate(m.at) : m.text}
              </li>
            ))}
          </ul>
          {o.note && <p className="mt-1">{o.note}</p>}
        </details>
      )}
      {reasons.length > 0 && <p className="mt-auto pt-3 text-xs text-muted">Fits you: {reasons.join(' · ')}</p>}
    </Card>
  )
}

export function Programs({ opportunities, now, profile }: { opportunities: OpportunitiesState; now: Date; profile: Profile | null }) {
  const [group, setGroup] = useState('all')
  const [everyone, setEveryone] = useState(false)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const live = useMemo(() => {
    if (opportunities.status !== 'ready') return []
    // Yearly programs stay listed when closed; everything else goes once it is over.
    return opportunities.data.items.filter((o) => statusAt(o, now) !== 'closed' || o.kind === 'open_source' || o.kind === 'fellowship' || o.kind === 'scholarship' || o.kind === 'research')
  }, [opportunities, now])
  const open = useMemo(() => live.filter((o) => everyone || canEnter(o, profile)), [live, everyone, profile])
  const shown = useMemo(() => {
    const kinds = GROUPS.find((g) => g.id === group)?.kinds
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const text = (o: Opportunity) => [o.name, o.org, o.what, o.location, KIND_LABEL[o.kind], ...o.tags].join(' ').toLowerCase()
    return rankOpportunities(
      open.filter((o) => (!kinds || kinds.includes(o.kind)) && words.every((w) => text(o).includes(w))),
      profile,
      now,
    )
  }, [open, group, query, profile, now])

  if (opportunities.status === 'loading') return <PageHeader title="Opportunities" sub="Loading…" />
  if (opportunities.status === 'error') return <PageHeader title="Opportunities" sub={`Couldn't load: ${opportunities.message}`} />
  const file = opportunities.data
  const hiddenCount = live.filter((o) => !canEnter(o, profile)).length
  const pick = (id: string) => {
    setGroup(id)
    setLimit(PAGE)
  }
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={opportunities.sample ? 'Sample data' : `Checked ${sinceLabel(file.generated_at, now)}`}
        title="Opportunities"
        sub="Useful things to do while you apply. Closing soon and new ones come first. Details come from the organisers, and what they don't say is marked."
      />
      <div role="group" aria-label="Type" className="flex flex-wrap gap-2">
        {[{ id: 'all', label: 'All', kinds: null }, ...GROUPS].map((g) => {
          const n = g.kinds ? open.filter((o) => g.kinds!.includes(o.kind)).length : open.length
          if (!n) return null
          return (
            <button
              key={g.id}
              type="button"
              aria-pressed={group === g.id}
              onClick={() => pick(g.id)}
              className={cx('inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium', group === g.id ? 'border-ink bg-ink text-white' : 'border-line bg-surface text-ink-2 hover:border-ink')}
            >
              {g.label} <span className={cx('text-xs tabular-nums', group === g.id ? 'text-white/70' : 'text-muted')}>{n}</span>
            </button>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name, topic or city"
          aria-label="Search opportunities"
          className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none sm:w-72"
        />
        {(hiddenCount > 0 || everyone) && (
          <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-ink-2">
            <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} className="size-4 accent-[#0a0a0a]" />
            Show {hiddenCount} that don't fit: students only, in person abroad, or other skills
          </label>
        )}
      </div>
      {shown.length ? (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {shown.slice(0, limit).map((o) => (
              <OppCard key={o.id} o={o} now={now} profile={profile} />
            ))}
          </div>
          {shown.length > limit && (
            <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="block w-full rounded-xl border border-line bg-surface py-3 text-[13px] font-semibold text-ink-2 hover:bg-subtle">
              Show {Math.min(PAGE, shown.length - limit)} more
            </button>
          )}
        </>
      ) : (
        <Card>
          <EmptyState icon={<SearchX className="size-6" />} title="Nothing here right now">
            {query ? 'Try fewer words.' : 'The next run checks again.'}
          </EmptyState>
        </Card>
      )}
    </div>
  )
}
