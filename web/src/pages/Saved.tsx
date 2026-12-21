import { Bookmark } from 'lucide-react'
import { useMemo } from 'react'
import { JobList } from '../components/JobList'
import { EmptyState, PageHeader } from '../components/Page'
import { Card } from '../components/ui'
import { DEFAULT_FILTERS, filterJobs } from '../lib/filter'
import type { PageProps } from './types'

export function Saved(props: PageProps) {
  const { feed, now, saved, hidden } = props
  const jobs = useMemo(
    () => filterJobs(feed.jobs, feed.companies, { ...DEFAULT_FILTERS, show: 'saved' }, saved.items, hidden.items, now),
    [feed, saved, hidden, now],
  )
  const gone = saved.items.size - jobs.length
  return (
    <div className="space-y-6">
      <PageHeader title="Saved" sub="Jobs you bookmarked. They are kept in this browser only." />
      <Card className="overflow-hidden">
        {jobs.length ? (
          <>
            <p className="border-b border-line px-5 py-3 text-sm text-muted">
              <span className="font-semibold text-ink">{jobs.length}</span> saved {jobs.length === 1 ? 'role' : 'roles'}
              {gone > 0 && `, ${gone} no longer listed`}
            </p>
            <JobList {...props} jobs={jobs} canHide={false} />
          </>
        ) : (
          <EmptyState icon={<Bookmark className="size-5" />} title="Nothing saved yet">
            <p>Tap the bookmark on any job to keep it here while you decide.</p>
            <a href="#/jobs" className="mt-4 inline-flex h-9 items-center rounded-lg bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-[#3d2fc4]">
              Browse jobs
            </a>
          </EmptyState>
        )}
      </Card>
    </div>
  )
}
