// Score every job once, then sort by match, by best chances, or by time.
import type { CompanyInfo, Job } from '../types'
import { competition, type Competition, type Level } from './competition'
import { shownTime } from './fresh'
import { features, nudge, type Weights } from './learn'
import { matchJob, type Match } from './match'
import type { Profile } from './profile'

export type SortMode = 'match' | 'chances' | 'newest'

export interface Scored {
  match: Match | null // null when there is no profile
  comp: Competition
}

const COMP_COST: Record<Level, number> = { low: 0, medium: 12, high: 25 }

export function scoreAll(
  jobs: Job[],
  companies: Record<string, CompanyInfo>,
  profile: Profile | null,
  weights: Weights,
  now: Date,
): Map<string, Scored> {
  const out = new Map<string, Scored>()
  for (const j of jobs) {
    const c = companies[j.company_id]
    const learned = profile ? nudge(weights, features(j, c)) : 0
    out.set(j.id, { match: profile ? matchJob(j, c, profile, now, learned) : null, comp: competition(j, c, now) })
  }
  return out
}

const time = (j: Job) => shownTime(j)?.getTime() ?? 0

/** "Best chances": a good match that few people are competing for. */
export function chancesKey(s: Scored): number {
  return (s.match?.score ?? 50) - COMP_COST[s.comp.level]
}

/** Sort a copy. Jobs the profile filters out go last (they only show with "Show all"). */
export function sortJobs(jobs: Job[], scored: Map<string, Scored>, mode: SortMode): Job[] {
  const get = (j: Job) => scored.get(j.id)
  const ok = (j: Job) => (get(j)?.match?.ok === false ? 0 : 1)
  const key = (j: Job) => {
    const s = get(j)
    if (!s || mode === 'newest') return 0
    return mode === 'chances' ? chancesKey(s) : (s.match?.score ?? 0)
  }
  return [...jobs].sort((a, b) => ok(b) - ok(a) || key(b) - key(a) || time(b) - time(a))
}

/** Keep only jobs that pass the profile's hard filters (unless showAll). */
export function keepMatches(jobs: Job[], scored: Map<string, Scored>, showAll: boolean): Job[] {
  return showAll ? jobs : jobs.filter((j) => scored.get(j.id)?.match?.ok !== false)
}
