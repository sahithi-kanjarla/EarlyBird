import { ArrowUpRight, SearchX } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyState, PageHeader } from '../components/Page'
import { Select } from '../components/Select'
import { LoadError, Waiting } from '../components/Widget'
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
  type OppKind,
  type Opportunity,
  type OpportunitiesState,
} from '../lib/opportunities'
import type { Profile } from '../lib/profile'

const PAGE = 12
/** Coming up, not confirmed and closed start short, so the page is not one long scroll. */
const SMALL = 3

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

/** Only what the organiser says is listed. The page says once that the rest is not stated. */
function OppCard({ o, now, profile }: { o: Opportunity; now: Date; profile: Profile | null }) {
  const status = statusAt(o, now)
  const reasons = fitReasons(o, profile).filter((r) => r !== 'Online' && r !== 'Paid')
  const list = isList(o)
  const undated = o.always || ['course', 'issue', 'earn', 'community'].includes(o.kind)
  const facts: [string, string | null | undefined][] = [
    ['When', when(o, now) ?? (undated ? 'Any time' : null)],
    ['Who', o.who],
    ['Pay or prize', o.pay ?? (o.tags.includes('paid') ? 'Paid, amount not stated' : null)],
    ['Cost', o.cost],
    ['Where', o.location || (o.tags.includes('online') || o.tags.includes('remote') ? 'Online' : null)],
  ]
  const more = !!o.milestones?.length || !!o.deadline_text
  return (
    <Card className="flex flex-col p-5">
      <div className="flex flex-wrap items-center gap-1.5">
        {closingSoon(o, now) && <span className="inline-flex h-[22px] items-center rounded-md bg-ink px-2 text-xs font-semibold text-white">Closing soon</span>}
        {isNew(o, now) && <Badge>New</Badge>}
        <span className="text-[13px] text-muted">{KIND_LABEL[o.kind]}</span>
      </div>
      <h3 className="mt-2 text-[15px] leading-snug font-semibold text-ink">
        <a href={o.url} target="_blank" rel="noreferrer" className="group inline-flex items-start gap-1 hover:underline">
          <span className="[overflow-wrap:anywhere]">{o.name}</span>
          <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-muted group-hover:text-ink" aria-hidden />
        </a>
      </h3>
      {o.org && o.org !== o.name && <p className="mt-0.5 text-[13px] text-muted">{o.org}</p>}
      {o.what && <p className="mt-2 text-sm text-ink-2">{o.what}</p>}
      {!list && facts.some(([, v]) => v) && (
        <dl className="mt-3 space-y-1">
          {facts.map(
            ([label, value]) =>
              value && (
                <div key={label} className="flex gap-2 text-[13px]">
                  <dt className="w-20 shrink-0 text-muted">{label}</dt>
                  <dd className={cx('min-w-0 [overflow-wrap:anywhere]', label === 'When' && closingSoon(o, now) ? 'font-semibold text-ink' : 'text-ink-2')}>{value}</dd>
                </div>
              ),
          )}
        </dl>
      )}
      <div className="mt-auto space-y-1 pt-3 text-[13px] text-muted">
        {reasons.length > 0 && <p className="text-ink-2">Fits you: {reasons.join(', ')}</p>}
        {status === 'unknown' && <p>{o.unconfirmed || 'We could not confirm if it is open.'}</p>}
        {more && (
          <details>
            <summary className="cursor-pointer font-medium text-ink-2">{o.milestones?.length ? 'Key dates' : 'What its page says'}</summary>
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
      </div>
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

  const intro = 'Programs, contests, grants and free courses that help you get hired, or paid.'
  if (opportunities.status !== 'ready')
    return (
      <div className="space-y-5">
        <PageHeader title="Opportunities" sub={intro} />
        <Card className="pt-4">{opportunities.status === 'loading' ? <Waiting rows={6} label="Loading opportunities" /> : <LoadError what="the opportunities" />}</Card>
      </div>
    )
  const file = opportunities.data
  const hiddenCount = all.filter((o) => !canEnter(o, profile, now)).length
  const count = (kinds: OppKind[] | null) => (kinds ? open.filter((o) => kinds.includes(o.kind)).length : open.length)
  const kinds = [{ id: 'all', label: 'Everything', kinds: null }, ...GROUPS].filter((g) => count(g.kinds)).map((g) => ({ id: g.id, label: `${g.label} (${count(g.kinds)})` }))
  const pick = (id: string) => {
    setGroup(id)
    setLimits({})
  }
  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        title="Opportunities"
        sub={
          <>
            {intro} {opportunities.sample ? 'Sample data.' : `Checked ${sinceLabel(file.generated_at, now)}.`}{' '}
            {profile ? (
              'What fits your profile comes first.'
            ) : (
              <a href="#/profile" className="font-semibold text-ink underline underline-offset-2">
                Fill in your profile to put the best ones first
              </a>
            )}
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <Select label="Show" value={group} options={kinds} onChange={pick} />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Name, topic or city"
          aria-label="Search opportunities"
          className="h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm placeholder:text-muted focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none sm:w-64"
        />
        {(hiddenCount > 0 || everyone) && (
          <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-[13px] text-ink-2" title="For students only, in person abroad, or for other skills">
            <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} className="size-4 accent-[#0a0a0a]" />
            Also show {hiddenCount} you probably can't enter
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
          <EmptyState icon={<SearchX className="size-6" />} title="Nothing found">
            {query ? 'Try fewer words.' : 'We check twice a day.'}
          </EmptyState>
        </Card>
      )}
    </div>
  )
}
