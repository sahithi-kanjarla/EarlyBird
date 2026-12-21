import { useState } from 'react'
import type { Feed, Job } from '../types'
import type { StoredSet } from '../lib/store'
import { JobRow } from './JobRow'

const PAGE = 30

/** A list of job rows with "Show more" paging. */
export function JobList({ jobs, feed, now, saved, hidden, openJob, canHide = true }: {
  jobs: Job[]
  feed: Feed
  now: Date
  saved: StoredSet
  hidden: StoredSet
  openJob: (j: Job) => void
  canHide?: boolean
}) {
  const [limit, setLimit] = useState(PAGE)
  return (
    <>
      <ul>
        {jobs.slice(0, limit).map((j) => (
          <JobRow
            key={j.id}
            job={j}
            company={feed.companies[j.company_id]}
            now={now}
            saved={saved.items.has(j.id)}
            onSave={() => saved.toggle(j.id)}
            onHide={canHide ? () => hidden.toggle(j.id) : undefined}
            onOpen={() => openJob(j)}
          />
        ))}
      </ul>
      {jobs.length > limit && (
        <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="block w-full border-t border-line py-3 text-[13px] font-semibold text-ink-2 hover:bg-subtle">
          Show {Math.min(PAGE, jobs.length - limit)} more
        </button>
      )}
    </>
  )
}
