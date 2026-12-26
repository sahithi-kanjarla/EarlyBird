import type { CompanyInfo, CompanyType, Job, JobType } from '../types'
import { systemOf } from '../../../shared/job'
import { isFresh, shownTime } from './fresh'
import { INDIA, namesPlace } from './places'

export type TypeFilter = 'all' | Exclude<JobType, 'unknown' | 'contract'>
/** The sections of the Jobs page. Many companies never say which they are, so those get a
 *  section of their own instead of a guess. */
export type Section = 'all' | CompanyType
export const sectionOf = (c: CompanyInfo | undefined): CompanyType => c?.type ?? 'unknown'

/** Hours. 720 (30 days) is everything we hold, jobs that give no date included. */
export type Window = 24 | 48 | 168 | 720

export interface Filters {
  query: string
  type: TypeFilter
  section: Section
  places: string[] // any of these; none means anywhere
  yc: boolean // only Y Combinator companies
  remoteOnly: boolean
  fillable: boolean // only forms the Apply Helper can fill
  hours: Window
  show: 'all' | 'saved'
}

export const DEFAULT_FILTERS: Filters = {
  query: '',
  type: 'all',
  section: 'all',
  places: [],
  yc: false,
  remoteOnly: false,
  fillable: false,
  hours: 24,
  show: 'all',
}

export function inIndia(job: Job): boolean {
  return job.remote_scope === 'india' || job.locations.some((l) => INDIA.test(l))
}

/** Any of the picked places is enough. "Remote" means remote jobs, "India" also its cities. */
export function matchesPlaces(job: Job, places: string[]): boolean {
  if (!places.length) return true
  return places.some((p) => {
    const q = p.trim().toLowerCase()
    if (q === 'remote') return job.remote === 'remote'
    if (q === 'india' && inIndia(job)) return true
    return job.locations.some((l) => namesPlace(l, p))
  })
}

export function inWindow(job: Job, hours: Window, now: Date): boolean {
  return hours === 720 ? !job.is_repost : isFresh(job, hours, now)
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
      if (f.show !== 'saved' && !inWindow(j, f.hours, now)) return false
      if (f.type !== 'all' && j.type !== f.type) return false
      if (f.section !== 'all' && sectionOf(companies[j.company_id]) !== f.section) return false
      if (f.remoteOnly && j.remote !== 'remote') return false
      if (f.fillable && !systemOf(j.id)) return false
      if (f.yc && !companies[j.company_id]?.yc) return false
      if (!matchesPlaces(j, f.places)) return false
      if (words.length) {
        const hay = `${j.title} ${companies[j.company_id]?.name ?? ''} ${j.department ?? ''}`.toLowerCase()
        if (!words.every((w) => hay.includes(w))) return false
      }
      return true
    })
    .sort((a, b) => (shownTime(b)?.getTime() ?? 0) - (shownTime(a)?.getTime() ?? 0))
}

/** Number of panel filters that differ from the defaults (search and time are shown elsewhere). */
export function activeFilters(f: Filters): number {
  return [f.type !== 'all', f.section !== 'all', f.places.length > 0, f.remoteOnly, f.fillable, f.yc].filter(Boolean).length
}
