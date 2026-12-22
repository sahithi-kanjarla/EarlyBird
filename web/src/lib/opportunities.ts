import { useDataFile, type DataState } from './datafile'
import type { Profile } from './profile'
import { prefersIndia } from './startups'

export type OppKind = 'open_source' | 'fellowship' | 'hackathon' | 'issue' | 'program'
export type OppStatus = 'open' | 'upcoming' | 'closed' | 'unknown'

export interface Milestone {
  label: string
  at?: string
  text?: string
}

export interface Opportunity {
  id: string
  name: string
  org?: string
  url: string
  kind: OppKind
  what?: string
  tags: string[]
  status: OppStatus
  opens_at?: string
  deadline?: string
  deadline_label?: string
  starts_at?: string
  ends_at?: string
  location?: string
  milestones?: Milestone[]
  note?: string
  source?: string
  checked_at?: string
}

export interface OpportunitiesFile {
  generated_at: string
  closing_days: number
  count: number
  checked: string[]
  problems: string[]
  items: Opportunity[]
}

export type OpportunitiesState = DataState<OpportunitiesFile>

const SAMPLE_URL = new URL('../../sample-data/opportunities.json', import.meta.url).href
export const useOpportunities = () => useDataFile<OpportunitiesFile>('opportunities.json', SAMPLE_URL)

const DAY = 86_400_000
export const CLOSING_DAYS = 14

const time = (iso?: string) => (iso ? new Date(iso).getTime() : NaN)

/** Status as of `now` (the file may be a day old: a deadline can pass in between). */
export function statusAt(o: Opportunity, now: Date): OppStatus {
  const t = now.getTime()
  if (o.deadline && time(o.deadline) < t) return 'closed'
  if (o.kind === 'hackathon' && o.ends_at && time(o.ends_at) < t) return 'closed'
  if (o.opens_at && o.deadline && time(o.opens_at) <= t) return 'open'
  return o.status
}

export function daysLeft(o: Opportunity, now: Date): number | null {
  if (!o.deadline) return null
  return Math.ceil((time(o.deadline) - now.getTime()) / DAY)
}

export function closingSoon(o: Opportunity, now: Date, days = CLOSING_DAYS): boolean {
  const left = daysLeft(o, now)
  return left !== null && left >= 0 && left <= days && statusAt(o, now) !== 'closed'
}

/** The next date that matters: deadline if open, opening if upcoming, else the start. */
export function nextDate(o: Opportunity, now: Date): { label: string; at: string } | null {
  const status = statusAt(o, now)
  if (o.deadline && status !== 'closed' && (status === 'open' || !o.opens_at)) return { label: o.deadline_label || 'Deadline', at: o.deadline }
  if (o.opens_at && time(o.opens_at) > now.getTime()) return { label: 'Opens', at: o.opens_at }
  if (o.starts_at && time(o.starts_at) > now.getTime()) return { label: 'Starts', at: o.starts_at }
  return null
}

const LANG: Record<string, RegExp> = { python: /python|django|fastapi|flask/i, typescript: /typescript|javascript|react|node/i }

/** Why this fits the profile, as short reasons ("Python", "Online"). Empty means no signal. */
export function fitReasons(o: Opportunity, profile: Profile | null): string[] {
  if (!profile) return []
  const skills = profile.skills.join(' ')
  const out: string[] = []
  for (const [lang, re] of Object.entries(LANG)) if (o.tags.includes(lang) && re.test(skills)) out.push(lang === 'python' ? 'Python' : 'TypeScript')
  if (prefersIndia(profile)) {
    if (o.tags.includes('india') || o.location?.endsWith(', IN')) out.push('In India')
    else if (o.tags.includes('online')) out.push('Online')
  }
  if (o.tags.includes('paid') && profile.types_wanted.includes('internship')) out.push('Paid')
  return out
}

/** Hackathons outside India and not online are of little use to someone who wants India. */
export function farAway(o: Opportunity, profile: Profile | null): boolean {
  return o.kind === 'hackathon' && prefersIndia(profile) && o.tags.includes('in_person') && !o.location?.endsWith(', IN')
}

/** Closing soonest first, then upcoming by date, then the rest; fit breaks ties. */
export function rankOpportunities(list: Opportunity[], profile: Profile | null, now: Date): Opportunity[] {
  const order: Record<OppStatus, number> = { open: 0, upcoming: 1, unknown: 2, closed: 3 }
  const when = (o: Opportunity) => time(nextDate(o, now)?.at) || Infinity
  return [...list].sort(
    (a, b) =>
      Number(closingSoon(b, now)) - Number(closingSoon(a, now)) ||
      order[statusAt(a, now)] - order[statusAt(b, now)] ||
      fitReasons(b, profile).length - fitReasons(a, profile).length ||
      when(a) - when(b),
  )
}

export const KIND_LABEL: Record<OppKind, string> = {
  open_source: 'Open source',
  fellowship: 'Fellowship',
  hackathon: 'Hackathon',
  issue: 'Good first issue',
  program: 'Program',
}

export const STATUS_LABEL: Record<OppStatus, string> = { open: 'Open', upcoming: 'Upcoming', closed: 'Closed', unknown: 'Check site' }

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}
