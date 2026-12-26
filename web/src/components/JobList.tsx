import { useState } from 'react'
import type { Feed, Job } from '../types'
import type { Scored } from '../lib/rank'
import type { HiddenJobs } from '../lib/notForMe'
import type { StoredSet } from '../lib/store'
import { JobRow, type Tick } from './JobRow'

const PAGE = 30

/** A list of job rows with "Show more" paging. */
export function JobList({ jobs, feed, now, saved, hidden, openJob, scored, tickOf, page = PAGE }: {
  jobs: Job[]
  feed: Feed
  now: Date
  saved: StoredSet
  hidden: HiddenJobs
  openJob: (j: Job) => void
  scored?: Map<string, Scored>
  /** Shows a tick box where this gives one. */
  tickOf?: (j: Job) => Tick | null
  page?: number
}) {
  const [limit, setLimit] = useState(page)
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
            onHide={(reason) => hidden.hide(j.id, reason)}
            onOpen={() => openJob(j)}
            scored={scored?.get(j.id)}
            tick={tickOf?.(j)}
          />
        ))}
      </ul>
      {jobs.length > limit && (
        <button type="button" onClick={() => setLimit((l) => l + page)} className="block w-full border-t border-line py-3 text-[13px] font-semibold text-ink-2 hover:bg-subtle">
          Show {Math.min(page, jobs.length - limit)} more
        </button>
      )}
    </>
  )
}
