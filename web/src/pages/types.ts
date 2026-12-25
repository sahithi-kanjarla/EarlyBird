import type { TrackerStore } from '../lib/tracker'
import type { NewsState } from '../lib/news'
import type { OpportunitiesState } from '../lib/opportunities'
import type { HiddenJobs } from '../lib/notForMe'
import type { Profile } from '../lib/profile'
import type { Scored } from '../lib/rank'
import type { StartupsState } from '../lib/startups'
import type { StoredSet } from '../lib/store'
import type { Feed, Job } from '../types'

/** What every page gets from the app. */
export interface PageProps {
  feed: Feed
  /** The other pages and widgets show while the big jobs file is still on its way. */
  feedStatus: 'loading' | 'error' | 'ready'
  now: Date
  saved: StoredSet
  hidden: HiddenJobs
  openJob: (job: Job) => void
  profile: Profile | null
  scored: Map<string, Scored>
  startups: StartupsState
  opportunities: OpportunitiesState
  news: NewsState
  tracker: TrackerStore
}
