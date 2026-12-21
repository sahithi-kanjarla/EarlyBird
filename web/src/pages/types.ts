import type { StoredSet } from '../lib/store'
import type { Feed, Job } from '../types'

/** What every page gets from the app. */
export interface PageProps {
  feed: Feed
  now: Date
  saved: StoredSet
  hidden: StoredSet
  openJob: (job: Job) => void
}
