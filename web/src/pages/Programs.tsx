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
  SECTIONS,
  shortDate,
  statusAt,
  STATUS_LABEL,
  type Opportunity,
  type OpportunitiesState,
} from '../lib/opportunities'
import { wantedRoles } from '../lib/posts'
import type { Profile } from '../lib/profile'

const PAGE = 24
/** Coming up, not confirmed and closed start short, so the page is not one long scroll. */
const SMALL = 6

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
  const undated = o.always || o.kind === 'course' || o.kind === 'issue' || o.kind === 'earn' || o.kind === 'community'
  return (
    <Card className="flex flex-col p-5">
      <div className="flex flex-wrap gap-1.5">
        {closingSoon(o, now) && <Badge tone="fresh">Closing soon</Badge>}
        {isNew(o, now) && <Badge tone="fresh">New</Badge>}
        <Badge tone="outline">{KIND_LABEL[o.kind]}</Badge>
        {!closingSoon(o, now) && o.kind !== 'issue' && <Badge tone="outline">{STATUS_LABEL[status]}</Badge>}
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
      {status === 'unknown' && <p className="mt-2 text-[13px] text-muted">{o.unconfirmed || 'We could not confirm if it is open.'}</p>}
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
          <summary className="cursor-pointer font-medium text-ink-2">{o.milestones?.length ? 'Key dates' : 'Where this comes from'}</summary>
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
      {(reasons.length > 0 || o.checked_at) && (
        <p className="mt-auto pt-3 text-xs text-muted">
          {reasons.length > 0 && <span className="block text-ink-2">Fits you: {reasons.join(' · ')}</span>}
          {o.checked_at && <span className="block">Checked {sinceLabel(o.checked_at, now)}</span>}
        </p>
      )}
    </Card>
  )
}

export function Programs({ opportunities, now, profile }: { opportunities: OpportunitiesState; now: Date; profile: Profile | null }) {
  const [group, setGroup] = useState('all')
  const [everyone, setEveryone] = useState(false)
  const [query, setQuery] = useState('')
  const [limits, setLimits] = useState<Record<string, number>>({})
  const all = useMemo(() => (opportunities.status === 'ready' ? opportunities.data.items : []), [opportunities])
  const open = useMemo(() => all.filter((o) => everyone || canEnter(o, profile, now)), [all, everyone, profile, now])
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
  const hiddenCount = all.filter((o) => !canEnter(o, profile, now)).length
  const roles = wantedRoles(profile)
  const pick = (id: string) => {
    setGroup(id)
    setLimits({})
  }
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={opportunities.sample ? 'Sample data' : `Checked ${sinceLabel(file.generated_at, now)}`}
        title="Opportunities"
        sub="Programs, contests and free courses. Open ones first, closed ones at the bottom. Checked twice a day."
      />
      <p className="text-[13px] text-ink-2">
        {profile ? (
          <>
            Sorted for you by {roles.length ? <>your roles ({roles.join(', ')})</> : 'your profile'}, then skills and cities.{' '}
          </>
        ) : (
          'Add your roles and skills to sort this for you. '
        )}
        <a href="#/profile" className="font-semibold text-ink underline underline-offset-2">
          {profile ? 'Change' : 'Open Profile'}
        </a>
      </p>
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
        <div className="space-y-8">
          {SECTIONS.map((sec) => {
            const items = shown.filter((o) => statusAt(o, now) === sec.status)
            if (!items.length) return null
            const limit = limits[sec.status] ?? (sec.status === 'open' ? PAGE : SMALL)
            return (
              <section key={sec.status} aria-label={sec.title}>
                <h2 className="text-lg font-semibold text-ink">
                  {sec.title} <span className="text-sm font-normal text-muted">{items.length}</span>
                </h2>
                <p className="mt-0.5 mb-3 text-[13px] text-muted">{sec.sub}</p>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {items.slice(0, limit).map((o) => (
                    <OppCard key={o.id} o={o} now={now} profile={profile} />
                  ))}
                </div>
                {items.length > limit && (
                  <button type="button" onClick={() => setLimits((l) => ({ ...l, [sec.status]: limit + PAGE }))} className="mt-4 block w-full rounded-xl border border-line bg-surface py-3 text-[13px] font-semibold text-ink-2 hover:bg-subtle">
                    Show {Math.min(PAGE, items.length - limit)} more
                  </button>
                )}
              </section>
            )
          })}
        </div>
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
