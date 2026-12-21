import type { CompanyInfo, Job, JobType } from '../types'
import { isFresh, shownTime } from './fresh'

export type TypeFilter = 'all' | Exclude<JobType, 'unknown' | 'contract'>
export type Window = 24 | 48 | 168

export interface Filters {
  query: string
  type: TypeFilter
  location: string
  remoteOnly: boolean
  hours: Window
  show: 'all' | 'saved'
}

export const DEFAULT_FILTERS: Filters = {
  query: '',
  type: 'all',
  location: '',
  remoteOnly: false,
  hours: 24,
  show: 'all',
}

const INDIA = /\b(india|bengaluru|bangalore|hyderabad|mumbai|pune|gurugram|gurgaon|delhi|noida|chennai|kolkata|ahmedabad)\b/i

export function inIndia(job: Job): boolean {
  return job.remote_scope === 'india' || job.locations.some((l) => INDIA.test(l))
}

/** Location search: matches any location text; "india" also matches Indian cities. */
export function matchesLocation(job: Job, text: string): boolean {
  const q = text.trim().toLowerCase()
  if (!q) return true
  if (q === 'india' && inIndia(job)) return true
  if (q === 'remote') return job.remote === 'remote'
  return job.locations.some((l) => l.toLowerCase().includes(q))
}

export function filterJobs(
  jobs: Job[],
  companies: Record<string, CompanyInfo>,
  f: Filters,
  saved: Set<string>,
  hidden: Set<string>,
  now: Date,
): Job[] {
  const words = f.query.toLowerCase().split(/\s+/).filter(Boolean)
  return jobs
    .filter((j) => {
      if (f.show === 'saved' ? !saved.has(j.id) : hidden.has(j.id)) return false
      if (f.show !== 'saved' && !isFresh(j, f.hours, now)) return false
      if (f.type !== 'all' && j.type !== f.type) return false
      if (f.remoteOnly && j.remote !== 'remote') return false
      if (!matchesLocation(j, f.location)) return false
      if (words.length) {
        const hay = `${j.title} ${companies[j.company_id]?.name ?? ''} ${j.department ?? ''}`.toLowerCase()
        if (!words.every((w) => hay.includes(w))) return false
      }
      return true
    })
    .sort((a, b) => (shownTime(b)?.getTime() ?? 0) - (shownTime(a)?.getTime() ?? 0))
}

/** Number of panel filters that differ from the defaults (search and time window are shown elsewhere). */
export function activeFilters(f: Filters): number {
  return [f.type !== 'all', f.location !== '', f.remoteOnly].filter(Boolean).length
}
