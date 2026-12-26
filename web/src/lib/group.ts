// Which jobs can go in an auto apply group. The user ticks them; jobs at favourite companies come
// ticked for a quick look. The Apply Helper checks every rule again and does the sending.
import { jobKey, NEEDS_PERSON, systemOf } from '../../../shared/job'
import { MAX_GROUP } from '../../../shared/messages'
import type { Feed, Job } from '../types'
import type { Scored } from './rank'
import type { TrackerData } from './tracker'

export const GOOD_MATCH = 60
export { MAX_GROUP }

export interface Candidate {
  job: Job
  company: string
  score: number
  favourite: boolean
  /** Why it can't be ticked; '' when it can. */
  blocked: string
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Companies where the user is talking to someone: nothing goes there by itself. */
export function pausedCompanies(t: TrackerData): string[] {
  return [...new Set(Object.values(t.items).filter((it) => it.stage === 'interview' || it.stage === 'offer').map((it) => it.company))]
}

/** Saved jobs, and good matches at favourite companies: favourites first, best match first. */
export function candidates(feed: Feed, scored: Map<string, Scored>, t: TrackerData, saved: Set<string>, favourites: Set<string>): Candidate[] {
  const paused = pausedCompanies(t)
  const done = new Set(Object.values(t.items).filter((it) => it.stage !== 'saved').map((it) => jobKey(it.id)))
  const roles = Object.values(t.items).filter((it) => it.stage !== 'saved')
  const out: Candidate[] = []
  for (const job of feed.jobs) {
    if (done.has(jobKey(job.id))) continue
    const match = scored.get(job.id)?.match
    const score = Math.max(0, Math.min(100, Math.round(match?.score ?? 0)))
    const favourite = favourites.has(job.company_id) && !!match?.ok && score >= GOOD_MATCH && !!systemOf(job.id)
    if (!favourite && !saved.has(job.id)) continue
    const company = feed.companies[job.company_id]?.name ?? job.company_id
    const blocked = !systemOf(job.id) ? 'The helper cannot fill this company’s form yet'
      : paused.some((c) => same(c, company)) ? `You are at interview stage with ${company}`
        : roles.some((r) => same(r.company, company) && same(r.title, job.title)) ? 'You already applied for this role'
          : ''
    out.push({ job, company, score, favourite, blocked })
  }
  return out.sort((a, b) => Number(b.favourite) - Number(a.favourite) || b.score - a.score).slice(0, 60)
}

/** Good matches the helper can fill, for when the saved ones cannot be. One per company, never ticked by themselves. */
export function suggestions(feed: Feed, scored: Map<string, Scored>, t: TrackerData, listed: Candidate[]): Candidate[] {
  const skip = new Set([...listed.map((c) => jobKey(c.job.id)), ...Object.keys(t.items).map(jobKey)])
  const busy = new Set(Object.values(t.items).filter((it) => it.stage !== 'saved').map((it) => it.company.trim().toLowerCase()))
  const best = new Map<string, Candidate>()
  for (const job of feed.jobs) {
    const system = systemOf(job.id)
    const match = scored.get(job.id)?.match
    if (!system || NEEDS_PERSON.includes(system) || !match?.ok || match.score < GOOD_MATCH || skip.has(jobKey(job.id))) continue
    const company = feed.companies[job.company_id]?.name ?? job.company_id
    const score = Math.min(100, Math.round(match.score))
    if (busy.has(company.trim().toLowerCase()) || (best.get(job.company_id)?.score ?? 0) >= score) continue
    best.set(job.company_id, { job, company, score, favourite: false, blocked: '' })
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, MAX_GROUP)
}

/** The helper can fill this job's form, and the user has not applied to it yet. */
export const canFill = (job: Job, t: TrackerData): boolean => !!systemOf(job.id) && (t.items[job.id]?.stage ?? 'saved') === 'saved'
export const asCandidate = (job: Job, feed: Feed, scored: Map<string, Scored>): Candidate => ({ job, company: feed.companies[job.company_id]?.name ?? job.company_id, score: Math.max(0, Math.min(100, Math.round(scored.get(job.id)?.match?.score ?? 0))), favourite: false, blocked: '' })

/** Ticked at first: favourites only, up to the most a group can hold. */
export const firstTicks = (list: Candidate[]): Set<string> => new Set(list.filter((c) => c.favourite && !c.blocked).slice(0, MAX_GROUP).map((c) => c.job.id))
