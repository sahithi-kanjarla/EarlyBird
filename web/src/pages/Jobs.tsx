import { useMemo, useState } from 'react'
import { FilterBar } from '../components/FilterBar'
import { JobRow } from '../components/JobRow'
import { DEFAULT_FILTERS, filterJobs, type Filters } from '../lib/filter'
import type { Feed } from '../types'

interface Props {
  feed: Feed
  now: Date
  saved: Set<string>
  hidden: Set<string>
  toggleSaved: (id: string) => void
  toggleHidden: (id: string) => void
  startSaved: boolean
}

const PAGE = 50

export function Jobs({ feed, now, saved, hidden, toggleSaved, toggleHidden, startSaved }: Props) {
  const [filters, setFilters] = useState<Filters>({ ...DEFAULT_FILTERS, show: startSaved ? 'saved' : 'all' })
  const [limit, setLimit] = useState(PAGE)
  const jobs = useMemo(
    () => filterJobs(feed.jobs, feed.companies, filters, saved, hidden, now),
    [feed, filters, saved, hidden, now],
  )
  const update = (f: Filters) => {
    setFilters(f)
    setLimit(PAGE)
  }

  return (
    <div className="max-w-4xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-3xl font-bold">Jobs</h1>
        <div className="flex rounded-lg border border-mist bg-card p-0.5 text-sm" role="group" aria-label="Show">
          {(['all', 'saved'] as const).map((s) => (
            <button
              key={s}
              onClick={() => update({ ...filters, show: s })}
              aria-pressed={filters.show === s}
              className={`rounded-md px-3 py-1 ${filters.show === s ? 'bg-ink text-white' : 'text-slate hover:text-ink'}`}
            >
              {s === 'all' ? 'Fresh jobs' : `Saved (${saved.size})`}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 mb-5 text-sm text-slate">
        Full-time roles and internships from company careers pages only. Click a title for details.
      </p>
      {filters.show === 'all' && <FilterBar value={filters} onChange={update} />}

      <p className="mt-5 text-sm text-slate" aria-live="polite">
        {jobs.length === 1 ? '1 job' : `${jobs.length} jobs`}
        {hidden.size > 0 && filters.show === 'all' && `, ${hidden.size} hidden by you`}
      </p>
      {jobs.length ? (
        <ul className="mt-1">
          {jobs.slice(0, limit).map((j) => (
            <JobRow
              key={j.id}
              job={j}
              company={feed.companies[j.company_id]}
              now={now}
              saved={saved.has(j.id)}
              onSave={() => toggleSaved(j.id)}
              onHide={filters.show === 'all' ? () => toggleHidden(j.id) : undefined}
            />
          ))}
        </ul>
      ) : (
        <div className="mt-6 rounded-xl border border-dashed border-mist p-6 text-slate">
          {filters.show === 'saved'
            ? 'Save a job with the bookmark button and it shows up here.'
            : 'No jobs match these filters. Try 48h or 7 days, or clear a filter.'}
        </div>
      )}
      {jobs.length > limit && (
        <button
          onClick={() => setLimit((l) => l + PAGE)}
          className="mt-4 w-full rounded-lg border border-mist bg-card py-2 text-sm font-bold hover:border-slate/40"
        >
          Show {Math.min(PAGE, jobs.length - limit)} more
        </button>
      )}
    </div>
  )
}
