import { ArrowUpRight } from 'lucide-react'
import { daysLeft, nextDate, rankOpportunities, shortDate, statusAt, type Opportunity, type OpportunitiesState } from '../lib/opportunities'
import { Card, CardHeader } from './ui'

function dateText(o: Opportunity, now: Date): string {
  if (statusAt(o, now) === 'closed') return 'Closed for now'
  const next = nextDate(o, now)
  if (!next) return 'No date read, check the page'
  const left = o.deadline === next.at ? daysLeft(o, now) : null
  return `${next.label} ${shortDate(next.at)}${left !== null && left <= 30 ? `, ${left} ${left === 1 ? 'day' : 'days'} left` : ''}`
}

/** Where the big IT companies take freshers in large numbers. Most refuse automated reading,
 *  so their jobs can't be in the list below: these links are the way in. */
export function HiringDrives({ opportunities, now }: { opportunities: OpportunitiesState; now: Date }) {
  if (opportunities.status !== 'ready') return null
  const drives = rankOpportunities(opportunities.data.items.filter((o) => o.kind === 'hiring'), null, now)
  if (!drives.length) return null
  return (
    <Card>
      <div className="border-b border-line">
        <CardHeader title={`Mass fresher hiring (${drives.length})`} sub="Official pages of the big IT companies. Their jobs are not all in the list below, so open these too." />
      </div>
      <ul className="grid gap-x-6 px-5 py-2 sm:grid-cols-2">
        {drives.map((o) => (
          <li key={o.id} className="min-w-0 py-2.5">
            <a href={o.url} target="_blank" rel="noreferrer" className="inline-flex items-start gap-1 text-sm font-semibold text-ink hover:underline">
              {o.name} <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-muted" aria-hidden />
            </a>
            {o.who && <p className="mt-0.5 text-[13px] text-ink-2">{o.who}</p>}
            <p className="mt-0.5 text-xs text-muted">{dateText(o, now)}</p>
          </li>
        ))}
      </ul>
    </Card>
  )
}
