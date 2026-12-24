import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { DailyCard } from '../components/DailyCard'
import { JobRow } from '../components/JobRow'
import { PageHeader } from '../components/Page'
import { LoadError, OldData, Quiet, Waiting, Widget } from '../components/Widget'
import { isFresh, sinceLabel } from '../lib/fresh'
import { filterPosts, postedLabel, SITE_NAME, useLivePosts } from '../lib/livePosts'
import { topNews } from '../lib/news'
import { canEnter, closingSoon, daysLeft, fitReasons, isList, KIND_LABEL, nextDate, rankOpportunities, shortDate, statusAt, type Opportunity } from '../lib/opportunities'
import { searchLinks, wantedRoles } from '../lib/posts'
import { bestNew, keepMatches, spread } from '../lib/rank'
import { jobsHref } from '../routes'
import { NewsRow } from './News'
import type { PageProps } from './types'

const link = 'font-semibold text-ink underline underline-offset-2 hover:no-underline'

/** 1. The best new jobs. The first thing on the page, on every screen. */
function BestJobs({ feed, feedStatus, now, saved, hidden, openJob, profile, scored, tracker, className }: PageProps & { className?: string }) {
  const best = useMemo(() => {
    const gone = (id: string) => hidden.items.has(id) || (tracker.data.items[id]?.stage ?? 'saved') !== 'saved'
    return spread(bestNew(feed.jobs, scored, !!profile, gone, now), profile ? 2 : 1)
  }, [feed, scored, profile, hidden.items, tracker.data.items, now])
  const title = profile ? 'Best new jobs for you' : 'New jobs for beginners'
  let body: ReactNode
  if (feedStatus === 'loading') body = <Waiting rows={5} label="Loading jobs" />
  else if (feedStatus === 'error') body = <LoadError what="the jobs" />
  else if (!best.length)
    body = (
      <Quiet>
        {profile ? (
          <>
            No open job fits everything in your profile right now. Add a role or a city in your{' '}
            <a href="#/profile" className={link}>
              profile
            </a>
            , or look through all jobs.
          </>
        ) : (
          'Nothing new in the last 3 days. New jobs are added about every hour.'
        )}
      </Quiet>
    )
  else
    body = (
      <ul className="border-t border-line">
        {best.slice(0, 6).map((j) => (
          <JobRow key={j.id} brief job={j} company={feed.companies[j.company_id]} now={now} saved={saved.items.has(j.id)} onSave={() => saved.toggle(j.id)} onOpen={() => openJob(j)} scored={scored.get(j.id)} />
        ))}
      </ul>
    )
  return (
    <Widget
      title={title}
      sub={profile ? 'Good new matches first. Press one to see why it fits.' : 'Internships and jobs that take people with no experience.'}
      href={jobsHref({ hours: 168 })}
      more={profile ? 'See all your matches' : 'See all jobs'}
      className={className}
    >
      {body}
    </Widget>
  )
}

/** "3 days left", or the next date. */
function whenText(o: Opportunity, now: Date): string {
  const left = closingSoon(o, now) ? daysLeft(o, now) : null
  if (left !== null) return left <= 0 ? 'Closes today' : left === 1 ? '1 day left' : `${left} days left`
  const next = nextDate(o, now)
  return next ? `${next.label} ${shortDate(next.at)}` : 'No deadline'
}

/** 3. What closes in the next two weeks, for this person. */
function Closing({ opportunities, now, profile }: Pick<PageProps, 'opportunities' | 'now' | 'profile'>) {
  const items = useMemo(() => {
    if (opportunities.status !== 'ready') return []
    const open = opportunities.data.items.filter((o) => !['issue', 'paper', 'talk'].includes(o.kind) && canEnter(o, profile, now) && !isList(o) && ['open', 'upcoming'].includes(statusAt(o, now)))
    const ranked = rankOpportunities(open, profile, now)
    const soon = ranked.filter((o) => closingSoon(o, now))
    // With a profile, only what has to do with it: a coding contest helps nobody in HR.
    const role = (o: Opportunity) => !profile || fitReasons(o, profile).some((r) => wantedRoles(profile).includes(r))
    const list = [...soon.filter(role), ...ranked.filter((o) => role(o) && !closingSoon(o, now)), ...ranked]
    return [...new Set(list)].slice(0, 4)
  }, [opportunities, profile, now])
  const soon = items.some((o) => closingSoon(o, now))
  return (
    <Widget title={soon || opportunities.status !== 'ready' ? 'Closing soon' : 'Open to you now'} sub={opportunities.status === 'ready' && opportunities.sample ? 'Sample data' : 'Contests, programs and grants.'} href="#/programs" more="See all opportunities">
      {opportunities.status === 'loading' ? (
        <Waiting label="Loading opportunities" />
      ) : opportunities.status === 'error' ? (
        <LoadError what="the opportunities" />
      ) : items.length ? (
        <ul className="pb-2">
          {items.map((o) => (
            <li key={o.id}>
              <a href={o.url} target="_blank" rel="noreferrer" className="block px-5 py-2.5 hover:bg-subtle/60 focus-visible:-outline-offset-2">
                <span className="line-clamp-2 text-sm leading-snug font-semibold text-ink">{o.name}</span>
                <span className="mt-0.5 block text-[13px] text-muted">
                  <span className={closingSoon(o, now) ? 'font-semibold text-ink-2' : ''}>{whenText(o, now)}</span> · {KIND_LABEL[o.kind]}
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <Quiet>Nothing has a deadline in the next two weeks.</Quiet>
      )}
    </Widget>
  )
}

const WEEK = 7 * 86_400_000

/** 4. Posts by people who are hiring, and the same search on LinkedIn itself. */
function PostsWidget({ profile, now }: Pick<PageProps, 'profile' | 'now'>) {
  const state = useLivePosts()
  const posts = useMemo(
    () => (state.status === 'ready' ? filterPosts(state.data.posts, { mine: true, site: 'all', query: '' }, profile).filter((p) => now.getTime() - new Date(p.posted_at).getTime() < WEEK) : []),
    [state, profile, now],
  )
  const searches = searchLinks(profile)
    .filter((l) => l.site === 'linkedin')
    .slice(0, 3)
  return (
    <Widget title="Hiring posts" sub="Written by people who are hiring." href="#/posts" more="See all posts and searches">
      {state.status === 'loading' ? (
        <Waiting rows={2} label="Loading posts" />
      ) : state.status === 'error' ? (
        <LoadError what="the posts" />
      ) : posts.length ? (
        <ul>
          {posts.slice(0, 3).map((p) => (
            <li key={p.id}>
              <a href={p.url} target="_blank" rel="noreferrer" className="block px-5 py-2.5 hover:bg-subtle/60 focus-visible:-outline-offset-2">
                <span className="block truncate text-sm font-semibold text-ink">{p.role}</span>
                <span className="mt-0.5 block text-[13px] text-muted">{[p.company, p.place ?? (p.remote ? 'Remote' : null), postedLabel(p.posted_at, now), SITE_NAME[p.site]].filter(Boolean).join(' · ')}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <Quiet>We found no post for {profile ? 'your roles' : 'beginners'} this week. LinkedIn may have some:</Quiet>
      )}
      <div className="px-5 pt-2 pb-4">
        {(posts.length > 0 || state.status === 'error') && <p className="mb-2 text-[13px] text-muted">Today's posts on LinkedIn for:</p>}
        <ul className="flex flex-wrap gap-2">
          {searches.map((l) => (
            <li key={l.url} className="max-w-full">
              <a href={l.url} target="_blank" rel="noreferrer" aria-label={`Search LinkedIn for ${l.role} hiring posts (opens in a new tab)`} className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-semibold text-ink hover:border-ink">
                <span className="truncate">{l.role}</span> <ArrowUpRight className="size-3.5 shrink-0" aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      </div>
    </Widget>
  )
}

/** 5. A few stories that say something about getting a job. */
function NewsWidget({ news, now, profile, className }: Pick<PageProps, 'news' | 'now' | 'profile'> & { className?: string }) {
  return (
    <Widget title="News for job seekers" sub={news.status === 'ready' && news.sample ? 'Sample data' : 'Who is hiring, who got money, and new tools.'} href="#/news" more="See all news" className={className}>
      {news.status === 'loading' ? (
        <Waiting label="Loading news" />
      ) : news.status === 'error' ? (
        <LoadError what="the news" />
      ) : news.data.items.length ? (
        <ol className="gap-x-2 pb-2 lg:grid lg:grid-cols-2">
          {topNews(news.data.items, now, 6, profile).map((it, i) => (
            <NewsRow key={it.id} it={it} now={now} compact extra={i > 3} />
          ))}
        </ol>
      ) : (
        <Quiet>No useful story in the last few days.</Quiet>
      )}
    </Widget>
  )
}

/** For a first visit: what this is, and the one thing that makes it better. */
function SetUp() {
  return (
    <a href="#/profile" className="group flex flex-col gap-3 rounded-xl bg-ink px-5 py-5 text-white shadow-card sm:flex-row sm:items-center sm:justify-between">
      <span>
        <span className="block text-base font-semibold">What job are you looking for?</span>
        <span className="mt-1 block text-sm text-white/80">Tell us the role, the city and your skills. Then everything here is picked for you. It takes a minute, needs no account, and stays in this browser.</span>
      </span>
      <span className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-white px-4 text-sm font-semibold text-ink">
        Set it up <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </span>
    </a>
  )
}

/** The dashboard. Widgets are in order of use: jobs, what needs you today, then deadlines,
 *  posts and news. The same order runs down the page on a phone. */
export function Today(props: PageProps) {
  const { feed, feedStatus, now, hidden, profile, scored, opportunities, news } = props
  const fresh = useMemo(() => {
    const day = feed.jobs.filter((j) => !hidden.items.has(j.id) && isFresh(j, 24, now))
    return keepMatches(day, scored, !profile).length
  }, [feed, hidden.items, scored, profile, now])
  const hour = now.getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const jobs = fresh === 1 ? 'job' : 'jobs'
  const heading =
    feedStatus !== 'ready' ? `${greeting}${profile?.name ? `, ${profile.name.split(' ')[0]}` : ''}` : profile ? (fresh ? `${fresh} new ${jobs} for you today` : 'No new job for you today') : `${fresh} new ${jobs} today`
  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        eyebrow={now.toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' })}
        title={heading}
        sub={
          feedStatus === 'ready'
            ? `Straight from the careers pages of ${Object.keys(feed.companies).length.toLocaleString('en-IN')} companies. Checked ${sinceLabel(feed.generated_at, now)}.`
            : 'Jobs straight from companies’ own careers pages.'
        }
      />
      <OldData at={feed.generated_at} now={now} />
      {!profile && <SetUp />}
      <div className="grid grid-cols-1 gap-5 sm:gap-6 md:grid-cols-2 xl:grid-cols-3">
        <BestJobs {...props} className="md:col-span-2 xl:row-span-2" />
        <DailyCard {...props} className="md:col-span-2 xl:col-span-1" />
        <Closing opportunities={opportunities} now={now} profile={profile} />
        <PostsWidget profile={profile} now={now} />
        <NewsWidget news={news} now={now} profile={profile} className="md:col-span-2" />
      </div>
    </div>
  )
}
