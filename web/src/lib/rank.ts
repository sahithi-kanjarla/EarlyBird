// Score every job once, then sort by match, by best chances, or by time.
import type { CompanyInfo, Job } from '../types'
import { competition, type Competition, type Level } from './competition'
import { shownTime } from './fresh'
import { features, nudge, type Weights } from './learn'
import { matchJob, nearMiss, type Match } from './match'
import { effectOn, type NotForMeItem } from './notForMe'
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
  notForMe: NotForMeItem[] = [],
): Map<string, Scored> {
  const out = new Map<string, Scored>()
  for (const j of jobs) {
    const c = companies[j.company_id]
    const no = effectOn(j, notForMe)
    const learned = (profile ? nudge(weights, features(j, c)) : 0) + no.points
    const match = profile ? matchJob(j, c, profile, now, learned) : null
    if (match) match.gaps.push(...no.why)
    if (match && no.block && match.ok) Object.assign(match, { ok: false, whyNot: no.block })
    else if (match?.whyNot && profile) match.near = nearMiss(j, c, profile, match.whyNot) ?? undefined
    out.set(j.id, { match, comp: competition(j, c, now) })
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

/** Jobs the profile left out for one small thing, best first. */
export function nearMisses(jobs: Job[], scored: Map<string, Scored>): Job[] {
  const score = (j: Job) => scored.get(j.id)?.match?.score ?? 0
  return jobs.filter((j) => scored.get(j.id)?.match?.near).sort((a, b) => score(b) - score(a) || time(b) - time(a))
}

/** Keep only jobs that pass the profile's hard filters (unless showAll). */
export function keepMatches(jobs: Job[], scored: Map<string, Scored>, showAll: boolean): Job[] {
  return showAll ? jobs : jobs.filter((j) => scored.get(j.id)?.match?.ok !== false)
}
