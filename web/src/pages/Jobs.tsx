import { SearchX, Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FilterPanel } from '../components/FilterPanel'
import { HiringDrives } from '../components/HiringDrives'
import { JobList } from '../components/JobList'
import { EmptyState, PageHeader } from '../components/Page'
import { NotForMeList } from '../components/NotForMe'
import { Card, CardHeader, Kbd, Segmented } from '../components/ui'
import { activeFilters, DEFAULT_FILTERS, filterJobs, sectionOf, type Filters, type Section, type Window } from '../lib/filter'
import { keepMatches, nearMisses, sortJobs, withEveryCompany, type SortMode } from '../lib/rank'
import { cx } from '../lib/cx'
import { countBy } from '../lib/stats'
import { jobsHref } from '../routes'
import type { PageProps } from './types'

const WINDOWS: { id: Window; label: string }[] = [
  { id: 24, label: '24h' },
  { id: 48, label: '48h' },
  { id: 168, label: '7 days' },
  { id: 720, label: '30 days' },
]
const WINDOW_TEXT: Record<Window, string> = { 24: 'the last 24 hours', 48: 'the last 48 hours', 168: 'the last 7 days', 720: 'the last 30 days, or with no date' }
const SORTS: { id: SortMode; label: string }[] = [
  { id: 'match', label: 'Best match' },
  { id: 'chances', label: 'Best chances' },
  { id: 'newest', label: 'Newest' },
]
const SORT_TEXT: Record<SortMode, string> = { match: 'best match first', chances: 'best chances first: good match, low competition', newest: 'newest first' }

function initialSort(hasProfile: boolean): SortMode {
  const s = localStorage.getItem('jobscoop:sort') as SortMode | null
  if (s && SORTS.some((x) => x.id === s) && (hasProfile || s !== 'match')) return s
  return hasProfile ? 'match' : 'newest'
}

const SECTIONS: { id: Section; label: string; sub: string }[] = [
  { id: 'all', label: 'All companies', sub: 'Everything together' },
  { id: 'product', label: 'Product', sub: 'Build and sell their own product' },
  { id: 'service', label: 'Service', sub: 'IT services and consulting' },
  { id: 'unknown', label: 'Not sure', sub: "They don't say which they are" },
]

export function Jobs({ feed, now, saved, hidden, openJob, initial, profile, opportunities, scored: scoredAll }: PageProps & { initial: Filters }) {
  const [filters, setFilters] = useState<Filters>(initial)
  const [sheet, setSheet] = useState(false)
  const [sort, setSort] = useState<SortMode>(() => initialSort(!!profile))
  const [showAll, setShowAll] = useState(false)
  const [review, setReview] = useState(false)
  const search = useRef<HTMLInputElement>(null)

  const scored = useMemo(() => withEveryCompany(scoredAll), [scoredAll])
  const base = useMemo(() => filterJobs(feed.jobs, feed.companies, filters, saved.items, hidden.items, now), [feed, filters, saved, hidden, now])
  const jobs = useMemo(() => sortJobs(keepMatches(base, scored, showAll || !profile), scored, sort), [base, scored, showAll, profile, sort])
  // Below the matches: earlier ones still open, and jobs that miss by one small thing.
  const near = useMemo(() => (profile && !showAll ? nearMisses(base, scored) : []), [base, scored, showAll, profile])
  const earlier = useMemo(() => {
    if (!profile || showAll || filters.hours === 720 || filters.show === 'saved') return []
    const now30 = filterJobs(feed.jobs, feed.companies, { ...filters, hours: 720 }, saved.items, hidden.items, now)
    const shown = new Set(base.map((j) => j.id))
    return sortJobs(keepMatches(now30, scored, false).filter((j) => !shown.has(j.id)), scored, sort)
  }, [feed, filters, saved, hidden, now, base, scored, showAll, profile, sort])
  const filteredOut = base.length - keepMatches(base, scored, false).length
  useEffect(() => localStorage.setItem('jobscoop:sort', sort), [sort])
  const typeCounts = useMemo(
    () => countBy(filterJobs(feed.jobs, feed.companies, { ...filters, type: 'all' }, saved.items, hidden.items, now), (j) => j.type),
    [feed, filters, saved, hidden, now],
  )

  const sectionCounts = useMemo(() => {
    const all = filterJobs(feed.jobs, feed.companies, { ...filters, section: 'all' }, saved.items, hidden.items, now)
    const list = keepMatches(all, scored, showAll || !profile)
    const n: Partial<Record<Section, number>> = countBy(list, (j) => sectionOf(feed.companies[j.company_id]))
    return { all: list.length, product: n.product ?? 0, service: n.service ?? 0, unknown: n.unknown ?? 0 }
  }, [feed, filters, saved, hidden, now, scored, showAll, profile])

  // Keep the address in step with the filters so a view can be bookmarked or shared.
  useEffect(() => {
    history.replaceState(null, '', jobsHref(filters))
  }, [filters])

  // "/" jumps to search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement
      if (e.key === '/' && !typing) {
        e.preventDefault()
        search.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }))
  const nFilters = activeFilters(filters)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Jobs"
        sub="Full-time roles, internships and new grad jobs, straight from each company's own careers page."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Segmented label="Sort" value={sort} options={profile ? SORTS : SORTS.filter((x) => x.id !== 'match')} onChange={setSort} />
            <Segmented label="Posted within" value={filters.hours} options={WINDOWS} onChange={(hours) => set({ hours })} />
          </div>
        }
      />

      <div role="group" aria-label="Kind of company" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {SECTIONS.map((s) => {
          const on = filters.section === s.id
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              onClick={() => set({ section: s.id })}
              className={cx('rounded-xl border px-4 py-3 text-left transition-colors', on ? 'border-ink bg-ink text-white' : 'border-line bg-surface text-ink hover:border-ink')}
            >
              <span className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold">{s.label}</span>
                <span className="text-sm font-semibold tabular-nums">{sectionCounts[s.id]}</span>
              </span>
              <span className={cx('mt-0.5 block text-xs', on ? 'text-white/70' : 'text-muted')}>{s.sub}</span>
            </button>
          )
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-[248px_minmax(0,1fr)]">
        <Card className="hidden self-start lg:sticky lg:top-6 lg:block">
          <FilterPanel value={filters} onChange={setFilters} typeCounts={typeCounts} />
        </Card>

        <div className="min-w-0 space-y-3">
          <div className="flex gap-2">
            <label className="relative flex-1">
              <span className="sr-only">Search roles, companies or teams</span>
              <Search className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-faint" aria-hidden />
              <input
                ref={search}
                value={filters.query}
                onChange={(e) => set({ query: e.target.value })}
                placeholder="Search jobs"
                className="h-11 w-full rounded-xl border border-line bg-surface pr-12 pl-10 text-[15px] shadow-card placeholder:text-faint focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none"
              />
              <span className="absolute top-1/2 right-3 hidden -translate-y-1/2 sm:block">
                {filters.query ? (
                  <button type="button" onClick={() => set({ query: '' })} aria-label="Clear search" className="rounded p-1 text-faint hover:text-ink">
                    <X className="size-4" />
                  </button>
                ) : (
                  <Kbd>/</Kbd>
                )}
              </span>
            </label>
            <button
              type="button"
              onClick={() => setSheet(true)}
              className="inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3.5 text-sm font-semibold text-ink-2 shadow-card hover:bg-subtle lg:hidden"
            >
              <SlidersHorizontal className="size-4" aria-hidden /> Filters
              {nFilters > 0 && <span className="grid size-5 place-items-center rounded-full bg-brand text-[11px] text-white">{nFilters}</span>}
            </button>
          </div>

          {filters.section === 'service' && <HiringDrives opportunities={opportunities} now={now} />}
          {review && <NotForMeList store={hidden.store} now={now} />}
          {/* not overflow-hidden: the "Not for me" menu may reach past the last row */}
          <Card>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-5 py-3">
              <p className="text-sm text-muted" aria-live="polite">
                <span className="font-semibold text-ink">{jobs.length}</span> {profile && !showAll ? (jobs.length === 1 ? 'match' : 'matches') : jobs.length === 1 ? 'role' : 'roles'} posted in{' '}
                {WINDOW_TEXT[filters.hours]}, {SORT_TEXT[sort]}
              </p>
              {profile && filteredOut > 0 && (
                <button type="button" onClick={() => setShowAll((v) => !v)} aria-pressed={showAll} className="text-[13px] font-semibold text-brand hover:underline">
                  {showAll ? 'Only my matches' : `Show all (${filteredOut} filtered out)`}
                </button>
              )}
              {!profile && (
                <a href="#/profile" className="text-[13px] font-semibold text-brand hover:underline">
                  Set up your profile to rank these
                </a>
              )}
              {hidden.items.size > 0 && (
                <button type="button" onClick={() => setReview((v) => !v)} aria-expanded={review} className="text-[13px] font-semibold text-brand hover:underline">
                  {review ? 'Close the list' : `${hidden.items.size} not for you`}
                </button>
              )}
            </div>
            {jobs.length ? (
              <JobList key={JSON.stringify([filters, sort, showAll])} jobs={jobs} feed={feed} now={now} saved={saved} hidden={hidden} openJob={openJob} scored={scored} />
            ) : (
              <EmptyState icon={<SearchX className="size-5" />} title="No roles match these filters">
                <p>{profile && !showAll && filteredOut > 0 ? `Your profile filtered out ${filteredOut}. Show them, widen the time window or clear a filter.` : 'Widen the time window or clear a filter.'}</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {profile && !showAll && filteredOut > 0 && (
                    <button type="button" onClick={() => setShowAll(true)} className="h-9 rounded-lg border border-line px-3 text-[13px] font-semibold text-ink-2 hover:bg-subtle">
                      Show all
                    </button>
                  )}
                  {filters.hours !== 720 && (
                    <button type="button" onClick={() => set({ hours: filters.hours === 168 ? 720 : 168 })} className="h-9 rounded-lg border border-line px-3 text-[13px] font-semibold text-ink-2 hover:bg-subtle">
                      Show the last {filters.hours === 168 ? '30' : '7'} days
                    </button>
                  )}
                  <button type="button" onClick={() => setFilters({ ...DEFAULT_FILTERS, hours: filters.hours, section: filters.section })} className="h-9 rounded-lg bg-brand px-3 text-[13px] font-semibold text-white hover:bg-[#27272a]">
                    Clear filters
                  </button>
                </div>
              </EmptyState>
            )}
          </Card>
          {[
            { key: 'earlier', list: earlier, title: 'Earlier matches, still open', sub: `They fit your profile but were posted before ${WINDOW_TEXT[filters.hours]}, or give no date.` },
            { key: 'near', list: near, title: 'Worth a look', sub: `Posted in ${WINDOW_TEXT[filters.hours]}. Each one misses your profile by one small thing.` },
          ].map(
            (s) =>
              s.list.length > 0 && (
                <Card key={s.key}>
                  <div className="border-b border-line">
                    <CardHeader title={`${s.title} (${s.list.length})`} sub={s.sub} />
                  </div>
                  <JobList key={JSON.stringify([filters, sort])} page={10} jobs={s.list} feed={feed} now={now} saved={saved} hidden={hidden} openJob={openJob} scored={scored} />
                </Card>
              ),
          )}
        </div>
      </div>

      {sheet && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="animate-fade absolute inset-0 bg-ink/25 backdrop-blur-[2px]" onClick={() => setSheet(false)} aria-hidden />
          <aside role="dialog" aria-modal="true" aria-label="Filters" className="animate-drawer-right absolute inset-y-0 right-0 flex w-[320px] max-w-[88vw] flex-col bg-surface shadow-pop">
            <div className="flex h-14 items-center justify-between border-b border-line pr-2 pl-4">
              <h2 className="text-[15px] font-semibold">Filters</h2>
              <button type="button" onClick={() => setSheet(false)} aria-label="Close filters" className="grid size-10 place-items-center rounded-lg text-muted hover:bg-subtle hover:text-ink">
                <X className="size-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <FilterPanel value={filters} onChange={setFilters} typeCounts={typeCounts} />
            </div>
            <div className="border-t border-line p-4">
              <button type="button" onClick={() => setSheet(false)} className="h-10 w-full rounded-lg bg-brand text-sm font-semibold text-white">
                Show {jobs.length} {jobs.length === 1 ? 'role' : 'roles'}
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}
