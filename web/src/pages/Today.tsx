import { CompanyLogo } from '../components/CompanyLogo'
import { ArrowRight, Briefcase, CalendarClock, Globe2, MailCheck, MapPin, Sunrise } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { DailyCard } from '../components/DailyCard'
import { InboxCard } from '../components/InboxCard'
import { JobRow } from '../components/JobRow'
import { PageHeader } from '../components/Page'
import { Card, CardHeader, Segmented } from '../components/ui'
import { cx } from '../lib/cx'
import { DEFAULT_FILTERS, filterJobs } from '../lib/filter'
import { isFresh, sinceLabel } from '../lib/fresh'
import { topNews } from '../lib/news'
import { closingSoon, CLOSING_DAYS, daysLeft, nextDate, rankOpportunities, shortDate, statusAt, canEnter, isList } from '../lib/opportunities'
import { keepMatches, sortJobs } from '../lib/rank'
import { applyProfile, isHiring, money, rankStartups, STAGE_LABEL } from '../lib/startups'
import { countBy, perDay, summary, topCompanies } from '../lib/stats'
import { daysSince, followUpDraft, followUpsDue, markFollowedUp, type TrackerStore } from '../lib/tracker'
import { jobsHref } from '../routes'
import { NewsRow } from './News'
import type { PageProps } from './types'

function Kpi({ href, label, value, sub, icon, accent }: { href: string; label: string; value: number; sub: string; icon: ReactNode; accent?: boolean }) {
  return (
    <a href={href} className="group relative overflow-hidden rounded-xl border border-line bg-surface p-4 shadow-card transition-all hover:border-line-strong hover:shadow-pop">
      {accent && <span className="bg-fresh-gradient absolute inset-x-0 top-0 h-0.5" aria-hidden />}
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-medium text-muted">{label}</span>
        <span className={cx('grid size-7 place-items-center rounded-lg', accent ? 'bg-fresh-soft text-fresh-ink' : 'bg-subtle text-muted')}>{icon}</span>
      </div>
      <div className="mt-2 text-[30px] leading-none font-semibold tracking-[-0.02em] text-ink tabular-nums">{value}</div>
      <div className="mt-2 flex items-center justify-between text-xs text-muted">
        <span>{sub}</span>
        <ArrowRight className="size-3.5 -translate-x-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" aria-hidden />
      </div>
    </a>
  )
}

/** New roles per day: a single-series bar chart. Today's bar is black, the rest grey. */
function WeekChart({ days }: { days: { label: string; count: number }[] }) {
  const max = Math.max(1, ...days.map((d) => d.count))
  return (
    <div className="px-5 pb-5">
      <div className="flex h-32 items-end gap-2" role="img" aria-label={days.map((d) => `${d.label}: ${d.count}`).join(', ')}>
        {days.map((d, i) => {
          const today = i === days.length - 1
          return (
            <div key={d.label} className="group flex h-full flex-1 flex-col items-center justify-end gap-1.5" title={`${d.count} new on ${d.label}`}>
              <span className={cx('text-[11px] font-semibold tabular-nums', today ? 'text-fresh-ink' : 'text-muted')}>{d.count}</span>
              <div
                className={cx('w-full max-w-7 rounded-t-[4px] transition-opacity group-hover:opacity-80', today ? 'bg-fresh-gradient' : 'bg-[#e4e4e7]')}
                style={{ height: `${Math.max(4, (d.count / max) * 100)}%` }}
              />
            </div>
          )
        })}
      </div>
      <div className="mt-2 flex gap-2 border-t border-line pt-2">
        {days.map((d, i) => (
          <span key={d.label} className={cx('flex-1 text-center text-[11px]', i === days.length - 1 ? 'font-semibold text-ink' : 'text-muted')}>
            {d.label}
          </span>
        ))}
      </div>
    </div>
  )
}

function TypeMeters({ counts, total }: { counts: Record<string, number>; total: number }) {
  const rows = [
    { id: 'full_time' as const, label: 'Full-time' },
    { id: 'internship' as const, label: 'Internships' },
    { id: 'new_grad' as const, label: 'New grad' },
  ]
  return (
    <ul className="space-y-1 px-2 pb-3">
      {rows.map((r) => {
        const n = counts[r.id] ?? 0
        return (
          <li key={r.id}>
            <a href={jobsHref({ type: r.id, hours: 48 })} className="block rounded-lg px-3 py-2 hover:bg-subtle">
              <div className="flex items-baseline justify-between text-sm">
                <span className="font-medium text-ink-2">{r.label}</span>
                <span className="font-semibold text-ink tabular-nums">{n}</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-subtle">
                <div className="h-full rounded-full bg-brand" style={{ width: `${total ? (n / total) * 100 : 0}%` }} />
              </div>
            </a>
          </li>
        )
      })}
    </ul>
  )
}

/** Applications with no news for N days, each with a short follow-up email to copy. */
function FollowUps({ tracker, now, name }: { tracker: TrackerStore; now: Date; name: string }) {
  const [open, setOpen] = useState<string | null>(null)
  const due = followUpsDue(tracker.data, now).slice(0, 4)
  if (!due.length) return null
  return (
    <Card>
      <CardHeader
        title="Follow up"
        sub={`No news for ${tracker.data.followUpDays}+ days`}
        action={
          <a href="#/tracker" className="text-[13px] font-semibold text-brand hover:underline">
            Tracker
          </a>
        }
      />
      <ul className="px-2 pb-3">
        {due.map((it) => (
          <li key={it.id} className="rounded-lg px-3 py-2">
            <div className="flex items-start gap-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-fresh-soft text-fresh-ink">
                <MailCheck className="size-4" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink-2">{it.title}</span>
                <span className="block truncate text-xs text-muted">
                  {it.company} · applied {daysSince(it.applied_at, now)} days ago
                </span>
              </span>
            </div>
            <div className="mt-1.5 flex gap-3 pl-10 text-[13px] font-medium">
              <button
                type="button"
                onClick={() => setOpen(open === it.id ? null : it.id)}
                className="text-brand hover:underline"
                aria-expanded={open === it.id}
              >
                {open === it.id ? 'Hide draft' : 'Draft email'}
              </button>
              <button type="button" onClick={() => tracker.update((t) => markFollowedUp(t, it.id, new Date()))} className="text-muted hover:text-ink">
                Done
              </button>
            </div>
            {open === it.id && (
              <textarea
                readOnly
                value={followUpDraft(it, name)}
                aria-label={`Follow-up email for ${it.title}`}
                rows={9}
                className="mt-2 w-full rounded-lg border border-line bg-subtle p-2 text-[13px] text-ink-2"
              />
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** Deadlines in the next two weeks, or failing that the next few dates coming up. */
function ClosingSoon({ opportunities, now, profile }: Pick<PageProps, 'opportunities' | 'now' | 'profile'>) {
  if (opportunities.status !== 'ready') return null
  const items = opportunities.data.items.filter((o) => o.kind !== 'issue' && canEnter(o, profile) && !isList(o) && statusAt(o, now) !== 'closed')
  const soon = items.filter((o) => closingSoon(o, now))
  const shown = (soon.length ? soon : rankOpportunities(items.filter((o) => nextDate(o, now)), profile, now)).slice(0, 4)
  if (!shown.length) return null
  return (
    <Card>
      <CardHeader
        title={soon.length ? 'Closing soon' : 'Coming up'}
        sub={opportunities.sample ? 'Sample data' : soon.length ? `Deadlines in the next ${CLOSING_DAYS} days` : 'Programs and hackathons'}
        action={
          <a href="#/programs" className="text-[13px] font-semibold text-brand hover:underline">
            See all
          </a>
        }
      />
      <ul className="px-2 pb-3">
        {shown.map((o) => {
          const next = nextDate(o, now)
          const left = closingSoon(o, now) ? daysLeft(o, now) : null
          return (
            <li key={o.id}>
              <a href={o.url} target="_blank" rel="noreferrer" className="flex items-start gap-3 rounded-lg px-3 py-2 hover:bg-subtle">
                <span className={cx('grid size-7 shrink-0 place-items-center rounded-lg', left !== null ? 'bg-fresh-soft text-fresh-ink' : 'bg-subtle text-muted')}>
                  <CalendarClock className="size-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink-2">{o.name}</span>
                  <span className="block truncate text-xs text-muted">
                    {[left !== null ? (left === 0 ? 'Closes today' : `${left} days left`) : next && `${next.label} ${shortDate(next.at)}`, o.location].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </a>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function TechToday({ news, now, profile }: Pick<PageProps, 'news' | 'now' | 'profile'>) {
  if (news.status !== 'ready' || !news.data.items.length) return null
  return (
    <Card>
      <CardHeader
        title="News"
        sub={news.sample ? 'Sample data' : 'Hiring, funding and new tools'}
        action={
          <a href="#/news" className="text-[13px] font-semibold text-brand hover:underline">
            See all
          </a>
        }
      />
      <ol className="pb-2">
        {topNews(news.data.items, now, 5, profile).map((it) => (
          <NewsRow key={it.id} it={it} now={now} compact />
        ))}
      </ol>
    </Card>
  )
}

type View = 'match' | 'chances' | 'all'

const VIEW_TEXT: Record<View, [string, string]> = {
  match: ['Top matches for you', 'Posted in the last 48 hours, best match first'],
  chances: ['Best chances', 'Good matches with low competition, last 48 hours'],
  all: ['Freshest roles', 'Posted in the last 48 hours, newest first'],
}

function HiddenStartups({ startups, profile }: Pick<PageProps, 'startups' | 'profile'>) {
  if (startups.status !== 'ready') return null
  const top = rankStartups(applyProfile(startups.data.startups, profile), profile)
    .filter((s) => s.hidden)
    .slice(0, 4)
  return (
    <Card>
      <CardHeader
        title="Hidden startups"
        sub={startups.sample ? 'Sample data' : 'Small, quiet and real'}
        action={
          <a href="#/startups" className="text-[13px] font-semibold text-brand hover:underline">
            See all
          </a>
        }
      />
      <ul className="px-2 pb-3">
        {top.map((s) => (
          <li key={s.id}>
            <a href="#/startups" className="flex items-start gap-3 rounded-lg px-3 py-2 hover:bg-subtle">
              <CompanyLogo id={s.id.includes('.') ? s.id : undefined} name={s.name} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink-2">{s.name}</span>
                <span className="block truncate text-xs text-muted">
                  {[s.stage && (STAGE_LABEL[s.stage] ?? s.stage), money(s.total_raised_usd), s.team_size && `${s.team_size} people`, isHiring(s) && 'hiring', s.location]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
            </a>
          </li>
        ))}
        {!top.length && <li className="px-3 py-2 text-sm text-muted">None found yet.</li>}
      </ul>
    </Card>
  )
}

export function Today({ feed, now, saved, hidden, openJob, profile, scored, startups, opportunities, news, tracker }: PageProps) {
  const [view, setView] = useState<View>(profile ? 'match' : 'all')
  const visible = feed.jobs.filter((j) => !hidden.items.has(j.id))
  const s = summary(visible, now)
  const fresh = filterJobs(feed.jobs, feed.companies, { ...DEFAULT_FILTERS, hours: 48 }, saved.items, hidden.items, now)
  const top = view === 'all' ? fresh : sortJobs(keepMatches(fresh, scored, !profile), scored, view)
  const [title, sub] = VIEW_TEXT[view]
  const views: { id: View; label: string }[] = profile
    ? [
        { id: 'match', label: 'Matches' },
        { id: 'chances', label: 'Best chances' },
        { id: 'all', label: 'Show all' },
      ]
    : [
        { id: 'all', label: 'Newest' },
        { id: 'chances', label: 'Best chances' },
      ]
  const fresh48 = visible.filter((j) => isFresh(j, 48, now))
  const companies = topCompanies(fresh48, feed.companies)
  const hour = now.getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const date = now.toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' })
  const boards = Object.keys(feed.companies).length

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`${greeting} · ${date}`}
        title={
          <>
            <span className="text-fresh-ink tabular-nums">{s.in24h}</span> new {s.in24h === 1 ? 'role' : 'roles'} in the last 24 hours
          </>
        }
        sub={`Straight from the careers pages of ${boards} companies. Checked ${sinceLabel(feed.generated_at, now)}.`}
        actions={
          <a href="#/jobs" className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-[#27272a]">
            Browse jobs <ArrowRight className="size-4" aria-hidden />
          </a>
        }
      />

      <DailyCard {...{ feed, now, saved, hidden, openJob, profile, scored, startups, opportunities, news, tracker }} />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi accent href={jobsHref()} label="New in 24 hours" value={s.in24h} sub={`${s.in3h} in the last 3 hours`} icon={<Sunrise className="size-4" />} />
        <Kpi href={jobsHref({ hours: 48 })} label="New in 48 hours" value={s.in48h} sub="Still early to apply" icon={<Briefcase className="size-4" />} />
        <Kpi href={jobsHref({ hours: 48, places: ['India'] })} label="In India" value={s.india48} sub="Last 48 hours" icon={<MapPin className="size-4" />} />
        <Kpi href={jobsHref({ hours: 48, remoteOnly: true })} label="Remote" value={s.remote48} sub="Last 48 hours" icon={<Globe2 className="size-4" />} />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="min-w-0 self-start overflow-hidden">
          <CardHeader title={title} sub={sub} action={<Segmented label="Show" value={view} options={views} onChange={setView} />} />
          {!profile && (
            <a href="#/profile" className="mx-5 mb-3 flex items-center justify-between gap-3 rounded-lg border border-dashed border-line-strong px-4 py-3 text-sm text-ink-2 hover:border-ink">
              <span>
                <span className="font-semibold text-ink">Rank these for you.</span> Import your profile.yaml or fill in your roles, places and skills.
              </span>
              <ArrowRight className="size-4 shrink-0" aria-hidden />
            </a>
          )}
          {top.length ? (
            <ul className="border-t border-line">
              {top.slice(0, 7).map((j) => (
                <JobRow
                  key={j.id}
                  job={j}
                  company={feed.companies[j.company_id]}
                  now={now}
                  saved={saved.items.has(j.id)}
                  onSave={() => saved.toggle(j.id)}
                  onHide={(reason) => hidden.hide(j.id, reason)}
                  onOpen={() => openJob(j)}
                  scored={scored.get(j.id)}
                />
              ))}
            </ul>
          ) : (
            <p className="border-t border-line px-5 py-10 text-center text-sm text-muted">
              {view !== 'all' && fresh.length ? 'None of the last 48 hours pass your filters. Try "Show all".' : 'Nothing new in the last 48 hours. Run the pipeline again to check.'}
            </p>
          )}
          {top.length > 7 && (
            <a href={jobsHref({ hours: 48 })} className="block border-t border-line px-5 py-3 text-center text-[13px] font-semibold text-ink-2 hover:bg-subtle">
              See {top.length - 7} more from the last 48 hours
            </a>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="New roles this week" sub="By the day they were posted" />
            <WeekChart days={perDay(visible, now)} />
          </Card>
          <Card>
            <CardHeader title="By role type" sub="Last 48 hours" />
            <TypeMeters counts={countBy(fresh48, (j) => j.type)} total={fresh48.length} />
          </Card>
          <Card>
            <CardHeader title="Most active companies" sub="Most new roles in 48 hours" />
            <ul className="px-2 pb-3">
              {companies.map((c) => (
                <li key={c.id}>
                  <a href={jobsHref({ hours: 48, query: c.name })} className="flex items-center gap-3 rounded-lg px-3 py-2 hover:bg-subtle">
                    <CompanyLogo id={c.id} name={c.name} size="sm" />
                    <span className="flex-1 truncate text-sm font-medium text-ink-2">{c.name}</span>
                    <span className="text-sm font-semibold text-ink tabular-nums">{c.count}</span>
                  </a>
                </li>
              ))}
              {!companies.length && <li className="px-3 py-2 text-sm text-muted">No new roles yet.</li>}
            </ul>
          </Card>
          <InboxCard tracker={tracker} />
          <FollowUps tracker={tracker} now={now} name={profile?.name ?? ''} />
          <ClosingSoon opportunities={opportunities} now={now} profile={profile} />
          <HiddenStartups startups={startups} profile={profile} />
          <TechToday news={news} now={now} profile={profile} />
        </div>
      </div>
    </div>
  )
}
