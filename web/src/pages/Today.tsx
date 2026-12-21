import { ArrowRight, Award, Newspaper, Rocket } from 'lucide-react'
import { JobRow } from '../components/JobRow'
import { DEFAULT_FILTERS, filterJobs, inIndia } from '../lib/filter'
import { isFresh, sinceLabel } from '../lib/fresh'
import type { Feed } from '../types'

interface Props {
  feed: Feed
  now: Date
  saved: Set<string>
  hidden: Set<string>
  toggleSaved: (id: string) => void
  toggleHidden: (id: string) => void
}

function Stat({ label, value, href }: { label: string; value: number; href?: string }) {
  const body = (
    <>
      <div className="font-display text-3xl font-bold tabular-nums">{value}</div>
      <div className="mt-0.5 text-sm text-slate">{label}</div>
    </>
  )
  const cls = 'rounded-xl border border-mist bg-card px-4 py-3'
  return href ? (
    <a href={href} className={`${cls} hover:border-slate/40`}>
      {body}
    </a>
  ) : (
    <div className={cls}>{body}</div>
  )
}

function Upcoming({ icon: Icon, title, text }: { icon: typeof Rocket; title: string; text: string }) {
  return (
    <div className="rounded-xl border border-dashed border-mist p-4">
      <div className="flex items-center gap-2 font-display font-medium">
        <Icon className="size-4 text-slate" aria-hidden /> {title}
      </div>
      <p className="mt-1 text-sm text-slate">{text}</p>
    </div>
  )
}

export function Today({ feed, now, saved, hidden, toggleSaved, toggleHidden }: Props) {
  const fresh24 = feed.jobs.filter((j) => isFresh(j, 24, now) && !hidden.has(j.id))
  const fresh48 = feed.jobs.filter((j) => isFresh(j, 48, now) && !hidden.has(j.id))
  const india = fresh48.filter(inIndia).length
  const top = filterJobs(feed.jobs, feed.companies, { ...DEFAULT_FILTERS, hours: 48 }, saved, hidden, now).slice(0, 8)
  const hour = now.getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const boards = Object.keys(feed.companies).length

  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0">
        <p className="text-slate">{greeting}</p>
        <h1 className="mt-1 max-w-[22ch] font-display text-3xl leading-tight font-bold sm:text-4xl">
          {fresh24.length === 1 ? '1 role opened' : `${fresh24.length} roles opened`} in the last 24 hours
        </h1>
        <p className="mt-2 text-sm text-slate">
          Checked {sinceLabel(feed.generated_at, now)}, straight from the careers pages of {boards} companies with
          jobs this week.
        </p>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="New in 24h" value={fresh24.length} href="#/jobs" />
          <Stat label="New in 48h" value={fresh48.length} href="#/jobs" />
          <Stat label="In India, 48h" value={india} />
          <Stat label="Saved by you" value={saved.size} href="#/jobs?saved" />
        </div>

        <div className="mt-8 flex items-baseline justify-between">
          <h2 className="font-display text-xl font-medium">Freshest jobs</h2>
          <a href="#/jobs" className="inline-flex items-center gap-1 text-sm font-bold text-sky hover:underline">
            See all jobs <ArrowRight className="size-4" aria-hidden />
          </a>
        </div>
        {top.length ? (
          <ul className="mt-2">
            {top.map((j) => (
              <JobRow
                key={j.id}
                job={j}
                company={feed.companies[j.company_id]}
                now={now}
                saved={saved.has(j.id)}
                onSave={() => toggleSaved(j.id)}
                onHide={() => toggleHidden(j.id)}
              />
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-slate">Nothing new in the last 48 hours. Run the pipeline again to check for new jobs.</p>
        )}
      </div>

      <aside className="space-y-3">
        <h2 className="font-display text-sm font-medium text-slate">Coming next</h2>
        <Upcoming icon={Rocket} title="Hidden startups" text="Recently funded teams that hire quietly, with their open roles." />
        <Upcoming icon={Award} title="Programs closing soon" text="GSoC, Outreachy, LFX and paid fellowships, with deadlines." />
        <Upcoming icon={Newspaper} title="Tech today" text="Eight headlines a day, one line each." />
      </aside>
    </div>
  )
}
