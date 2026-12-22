import { ArrowUpRight, Award, CalendarClock, Code2, MapPin, SearchX, Trophy } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyState, PageHeader } from '../components/Page'
import { Badge, Card, Segmented } from '../components/ui'
import { sinceLabel } from '../lib/fresh'
import {
  closingSoon,
  daysLeft,
  farAway,
  fitReasons,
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

type Tab = 'programs' | 'hackathons' | 'issues'
const TABS: { id: Tab; label: string }[] = [
  { id: 'programs', label: 'Programs' },
  { id: 'hackathons', label: 'Hackathons' },
  { id: 'issues', label: 'Good first issues' },
]
const inTab = (o: Opportunity, tab: Tab) => (tab === 'issues' ? o.kind === 'issue' : tab === 'hackathons' ? o.kind === 'hackathon' : o.kind !== 'issue' && o.kind !== 'hackathon')

function When({ o, now }: { o: Opportunity; now: Date }) {
  const next = nextDate(o, now)
  if (o.kind === 'hackathon' && o.starts_at) {
    const end = o.ends_at && shortDate(o.ends_at) !== shortDate(o.starts_at) ? ` – ${shortDate(o.ends_at)}` : ''
    return <span>{shortDate(o.starts_at) + end}</span>
  }
  if (!next) return null
  const left = o.deadline === next.at ? daysLeft(o, now) : null
  return (
    <span>
      {next.label}: {shortDate(next.at)}
      {left !== null && left <= 30 && <strong className="text-fresh-ink"> · {left === 0 ? 'today' : `${left} days left`}</strong>}
    </span>
  )
}

function OppCard({ o, now, profile }: { o: Opportunity; now: Date; profile: Profile | null }) {
  const status = statusAt(o, now)
  const reasons = fitReasons(o, profile)
  const Icon = o.kind === 'hackathon' ? Trophy : o.kind === 'issue' ? Code2 : Award
  return (
    <Card className="p-4">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-subtle text-ink-2">
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <a href={o.url} target="_blank" rel="noreferrer" className="group inline-flex items-start gap-1 font-semibold text-ink hover:underline">
            <span className="break-words">{o.name}</span>
            <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-muted group-hover:text-ink" aria-hidden />
          </a>
          {o.org && <p className="text-xs text-muted">{o.org}</p>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {closingSoon(o, now) ? <Badge tone="fresh">Closing soon</Badge> : <Badge tone={status === 'open' ? 'leaf' : 'outline'}>{STATUS_LABEL[status]}</Badge>}
            <Badge>{KIND_LABEL[o.kind]}</Badge>
            {o.tags.includes('paid') && !reasons.includes('Paid') && <Badge>Paid</Badge>}
            {reasons.map((r) => (
              <Badge key={r} tone="leaf">
                {r}
              </Badge>
            ))}
          </div>
          {o.what && <p className="mt-2 text-sm text-ink-2">{o.what}</p>}
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            {(nextDate(o, now) || o.starts_at) && (
              <span className="inline-flex items-center gap-1">
                <CalendarClock className="size-3.5" aria-hidden />
                <When o={o} now={now} />
              </span>
            )}
            {o.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5" aria-hidden />
                {o.location}
              </span>
            )}
          </p>
          {!!o.milestones?.length && (
            <details className="mt-2 text-xs text-muted">
              <summary className="cursor-pointer font-medium text-ink-2">Key dates</summary>
              <ul className="mt-1 space-y-0.5">
                {o.milestones.map((m) => (
                  <li key={m.label}>
                    {m.label}: {m.at ? shortDate(m.at) : m.text}
                  </li>
                ))}
              </ul>
              {o.note && <p className="mt-1 italic">{o.note}</p>}
            </details>
          )}
          {status === 'unknown' && !o.milestones?.length && <p className="mt-2 text-xs text-muted">No dates checked automatically: open the official page.</p>}
        </div>
      </div>
    </Card>
  )
}

export function Programs({ opportunities, now, profile }: { opportunities: OpportunitiesState; now: Date; profile: Profile | null }) {
  const [tab, setTab] = useState<Tab>('programs')
  const [nearby, setNearby] = useState(true)
  const list = useMemo(() => {
    if (opportunities.status !== 'ready') return []
    // Programs stay listed when closed (they reopen every year); hackathons and issues go.
    const items = opportunities.data.items.filter((o) => inTab(o, tab) && (tab === 'programs' || statusAt(o, now) !== 'closed'))
    return rankOpportunities(nearby ? items.filter((o) => !farAway(o, profile)) : items, profile, now)
  }, [opportunities, tab, nearby, profile, now])

  if (opportunities.status === 'loading') return <PageHeader title="Opportunities" sub="Loading…" />
  if (opportunities.status === 'error') return <PageHeader title="Opportunities" sub={`Couldn't load: ${opportunities.message}`} />
  const file = opportunities.data
  const hidesFar = tab === 'hackathons' && file.items.some((o) => farAway(o, profile))
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={opportunities.sample ? 'Sample data' : `Checked ${sinceLabel(file.generated_at, now)}`}
        title="Opportunities"
        sub="Paid programs, hackathons and good first issues, with dates from each official site."
      />
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={tab} onChange={setTab} options={TABS} label="Kind" />
        {hidesFar && (
          <button type="button" onClick={() => setNearby((v) => !v)} className="h-9 rounded-lg border border-line px-3 text-[13px] font-medium text-ink-2 hover:bg-subtle">
            {nearby ? 'Show in-person events abroad' : 'India and online only'}
          </button>
        )}
      </div>
      {list.length ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {list.map((o) => (
            <OppCard key={o.id} o={o} now={now} profile={profile} />
          ))}
        </div>
      ) : (
        <EmptyState icon={<SearchX className="size-6" />} title="Nothing here right now">
          The next run checks again.
        </EmptyState>
      )}
      {!!file.problems.length && <p className="text-xs text-muted">Couldn't check on the last run: {file.problems.join(', ')}.</p>}
    </div>
  )
}
