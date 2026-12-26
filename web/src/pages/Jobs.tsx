import { SearchX, Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FillBar } from '../components/FillBar'
import { FilterPanel } from '../components/FilterPanel'
import { HiringDrives } from '../components/HiringDrives'
import { JobList } from '../components/JobList'
import { EmptyState, PageHeader } from '../components/Page'
import { NotForMeList } from '../components/NotForMe'
import { Select } from '../components/Select'
import { OldData } from '../components/Widget'
import { Card, CardHeader, Kbd } from '../components/ui'
import { activeFilters, DEFAULT_FILTERS, filterJobs, sectionOf, type Filters, type Section, type TypeFilter, type Window } from '../lib/filter'
import { asCandidate, canFill, MAX_GROUP } from '../lib/group'
import { keepMatches, nearMisses, sortJobs, withEveryCompany, type SortMode } from '../lib/rank'
import { countBy } from '../lib/stats'
import { useDialog } from '../lib/useDialog'
import { jobsHref } from '../routes'
import type { Job } from '../types'
import type { PageProps } from './types'

const WINDOWS: { id: Window; label: string }[] = [
  { id: 24, label: 'the last 24 hours' },
  { id: 48, label: 'the last 2 days' },
  { id: 168, label: 'the last 7 days' },
  { id: 720, label: 'the last 30 days' },
]
const SORTS: { id: SortMode; label: string }[] = [
  { id: 'match', label: 'Best match' },
  { id: 'chances', label: 'Less crowded first' },
  { id: 'newest', label: 'Newest' },
]

function initialSort(hasProfile: boolean): SortMode {
  const s = localStorage.getItem('jobscoop:sort') as SortMode | null
  if (s && SORTS.some((x) => x.id === s) && (hasProfile || s !== 'match')) return s
  return hasProfile ? 'match' : 'newest'
}

const textButton = 'py-1 font-semibold text-ink underline underline-offset-2 hover:no-underline'

export function Jobs({ feed, now, saved, hidden, openJob, initial, profile, opportunities, tracker, scored: scoredAll }: PageProps & { initial: Filters }) {
  const [filters, setFilters] = useState<Filters>(initial)
  const [sheet, setSheet] = useState(false)
  const [sort, setSort] = useState<SortMode>(() => initialSort(!!profile))
  const [showAll, setShowAll] = useState(false)
  const [ticked, setTicked] = useState<Job[]>([])
  const [review, setReview] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const sheetBox = useRef<HTMLElement>(null)
  const closeSheet = useRef<HTMLButtonElement>(null)
  useDialog(sheetBox, sheet)
  useEffect(() => {
    if (!sheet) return
    closeSheet.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSheet(false)
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [sheet])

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
  // The numbers beside each filter count what the list would show, so they always agree.
  const typeCounts = useMemo(() => {
    const all = keepMatches(filterJobs(feed.jobs, feed.companies, { ...filters, type: 'all' }, saved.items, hidden.items, now), scored, showAll || !profile)
    return { ...countBy(all, (j) => j.type), all: all.length } as Partial<Record<TypeFilter, number>>
  }, [feed, filters, saved, hidden, now, scored, showAll, profile])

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
  const tickOf = (j: Job) => {
    if (!canFill(j, tracker.data)) return null
    const on = ticked.some((t) => t.id === j.id)
    return { on, disabled: !on && ticked.length >= MAX_GROUP, toggle: () => setTicked((l) => (on ? l.filter((t) => t.id !== j.id) : [...l, j])) }
  }
  const nFilters = activeFilters(filters)

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader title="Jobs" sub="Straight from each company's own careers page. Press a job to see the details." />
      <OldData at={feed.generated_at} now={now} />

      <div className="grid gap-6 lg:grid-cols-[248px_minmax(0,1fr)]">
        <Card className="hidden self-start lg:sticky lg:top-6 lg:block">
          <FilterPanel value={filters} onChange={setFilters} typeCounts={typeCounts} kindCounts={sectionCounts} />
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
                placeholder="Role, company or team"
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
            <div className="space-y-3 border-b border-line px-5 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                <h2 className="text-base font-semibold text-ink" aria-live="polite">
                  {jobs.length.toLocaleString('en-IN')} {jobs.length === 1 ? 'job' : 'jobs'}
                  {profile && !showAll && (jobs.length === 1 ? ' that fits you' : ' that fit you')}
                </h2>
                <div className="flex flex-wrap gap-2">
                  <Select label="Posted in" value={filters.hours} options={WINDOWS} onChange={(hours) => set({ hours })} />
                  <Select label="Order" value={sort} options={profile ? SORTS : SORTS.filter((x) => x.id !== 'match')} onChange={setSort} />
                </div>
              </div>
              <p className="text-[13px] text-ink-2">
                Tick jobs to fill their forms together. No box means you apply on that company's own site.{' '}
                <button type="button" aria-pressed={filters.fillable} onClick={() => set({ fillable: !filters.fillable })} className={textButton}>
                  {filters.fillable ? 'Show the others too' : 'Show only jobs with a box'}
                </button>
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] empty:hidden">
                {profile && filteredOut > 0 && (
                  <button type="button" onClick={() => setShowAll((v) => !v)} aria-pressed={showAll} className={textButton}>
                    {showAll ? 'Show only jobs that fit me' : `Show all ${base.length.toLocaleString('en-IN')} jobs`}
                  </button>
                )}
                {!profile && (
                  <a href="#/profile" className={textButton}>
                    Say what you want, and the best ones come first
                  </a>
                )}
                {hidden.items.size > 0 && (
                  <button type="button" onClick={() => setReview((v) => !v)} aria-expanded={review} className={textButton}>
                    {review ? 'Close the hidden list' : `${hidden.items.size} hidden by you`}
                  </button>
                )}
              </div>
            </div>
            {jobs.length ? (
              <JobList key={JSON.stringify([filters, sort, showAll])} jobs={jobs} feed={feed} now={now} saved={saved} hidden={hidden} openJob={openJob} scored={scored} tickOf={tickOf} />
            ) : (
              <EmptyState icon={<SearchX className="size-5" />} title={profile && !showAll && filteredOut > 0 ? 'No new job fits you here' : 'No job matches these filters'}>
                <p>{profile && !showAll && filteredOut > 0 ? `There are ${filteredOut} others that don't fit your profile. Look further back, or see them all.` : 'Look further back, or clear a filter.'}</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {profile && !showAll && filteredOut > 0 && (
                    <button type="button" onClick={() => setShowAll(true)} className="h-9 rounded-lg border border-line px-3 text-[13px] font-semibold text-ink-2 hover:bg-subtle">
                      See them all
                    </button>
                  )}
                  {filters.hours !== 720 && (
                    <button type="button" onClick={() => set({ hours: filters.hours === 168 ? 720 : 168 })} className="h-9 rounded-lg border border-line px-3 text-[13px] font-semibold text-ink-2 hover:bg-subtle">
                      Look back {filters.hours === 168 ? '30' : '7'} days
                    </button>
                  )}
                  <button type="button" onClick={() => setFilters({ ...DEFAULT_FILTERS, hours: filters.hours })} className="h-9 rounded-lg bg-brand px-3 text-[13px] font-semibold text-white hover:bg-[#27272a]">
                    Clear filters
                  </button>
                </div>
              </EmptyState>
            )}
          </Card>
          {[
            { key: 'earlier', list: earlier, title: 'Older jobs that fit you', sub: 'They fit you too, but are older or give no date.' },
            { key: 'near', list: near, title: 'Almost a fit', sub: 'Each one misses your profile by one small thing.' },
          ].map(
            (s) =>
              s.list.length > 0 && (
                <Card key={s.key}>
                  <div className="border-b border-line">
                    <CardHeader title={`${s.title} (${s.list.length})`} sub={s.sub} />
                  </div>
                  <JobList key={JSON.stringify([filters, sort])} page={10} jobs={s.list} feed={feed} now={now} saved={saved} hidden={hidden} openJob={openJob} scored={scored} tickOf={tickOf} />
                </Card>
              ),
          )}
          <FillBar chosen={ticked.map((j) => asCandidate(j, feed, scored))} profile={profile} tracker={tracker.data} onClear={() => setTicked([])} />
        </div>
      </div>

      {sheet && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="animate-fade absolute inset-0 bg-ink/25 backdrop-blur-[2px]" onClick={() => setSheet(false)} aria-hidden />
          <aside ref={sheetBox} role="dialog" aria-modal="true" aria-label="Filters" className="animate-drawer-right absolute inset-y-0 right-0 flex w-[320px] max-w-[88vw] flex-col bg-surface shadow-pop">
            <div className="flex h-14 items-center justify-between border-b border-line pr-2 pl-4">
              <h2 className="text-[15px] font-semibold">Filters</h2>
              <button ref={closeSheet} type="button" onClick={() => setSheet(false)} aria-label="Close filters" className="grid size-10 place-items-center rounded-lg text-muted hover:bg-subtle hover:text-ink">
                <X className="size-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <FilterPanel value={filters} onChange={setFilters} typeCounts={typeCounts} kindCounts={sectionCounts} />
            </div>
            <div className="border-t border-line p-4">
              <button type="button" onClick={() => setSheet(false)} className="h-10 w-full rounded-lg bg-brand text-sm font-semibold text-white">
                Show {jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}
