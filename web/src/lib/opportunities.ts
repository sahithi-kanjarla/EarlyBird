import { useDataFile, type DataState } from './datafile'
import { canonSkill, wantedDomains } from './match'
import type { Profile } from './profile'
import { hasPhrase, norm } from './rules'
import { prefersIndia } from './startups'

export type OppKind =
  | 'hackathon'
  | 'competition'
  | 'research'
  | 'paper'
  | 'fellowship'
  | 'grant'
  | 'scholarship'
  | 'startup'
  | 'open_source'
  | 'issue'
  | 'course'
  | 'event'
  | 'talk'
  | 'earn'
  | 'community'
  | 'program'
  | 'hiring'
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
  who?: string // empty: the organiser does not say, or we are not sure
  cost?: string
  pay?: string
  grad_ok?: boolean // can a 2026 graduate enter? missing: not stated
  india_ok?: boolean
  first_seen_at?: string
  deadline_text?: string // the official page's own sentence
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
  if (o.ends_at && !o.deadline && time(o.ends_at) < t) return 'closed'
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

/** Why this fits the profile, as short reasons ("Python", "Online"). Empty means no signal. */
export function fitReasons(o: Opportunity, profile: Profile | null): string[] {
  if (!profile) return []
  const mine = new Map(profile.skills.map((s) => [canonSkill(s).toLowerCase(), canonSkill(s)]))
  const out = o.tags.flatMap((t) => mine.get(t) ?? [])
  if (o.tags.includes('ai') && wantedDomains(profile).includes('ai')) out.push('AI')
  const where = norm(`${o.location ?? ''} ${o.tags.join(' ')}`)
  const city = profile.locations.preferred.find((c) => norm(c) !== 'remote' && (hasPhrase(where, c) || (norm(c) === 'bengaluru' && hasPhrase(where, 'bangalore'))))
  if (city) out.push(`In ${city}`)
  else if (prefersIndia(profile)) {
    if (o.tags.includes('india') || /, (IN|India)\b/.test(o.location ?? '')) out.push('In India')
    else if (o.tags.includes('online') || o.tags.includes('remote')) out.push('Online')
  }
  if (o.tags.includes('paid')) out.push('Paid')
  return [...new Set(out)]
}

/** Someone who graduated in 2026 and lives in India can enter, as far as anyone says. */
export function canEnter(o: Opportunity, profile: Profile | null): boolean {
  return o.grad_ok !== false && o.india_ok !== false && !farAway(o, profile) && (o.kind !== 'issue' || fitsSkills(o, profile))
}

/** Issue groups are named by skill; "india" holds projects built in India. */
function fitsSkills(o: Opportunity, profile: Profile | null): boolean {
  if (!profile?.skills.length || o.tags.includes('india')) return true
  const mine = new Set(profile.skills.map((s) => canonSkill(s).toLowerCase()))
  return o.tags.some((t) => mine.has(t))
}

/** Hackathons outside India and not online are of little use to someone who wants India. */
export function farAway(o: Opportunity, profile: Profile | null): boolean {
  return o.kind === 'hackathon' && prefersIndia(profile) && o.tags.includes('in_person') && !o.location?.endsWith(', IN')
}

/** A site to look through yourself, not one opportunity. */
export const isList = (o: Opportunity) => o.tags.includes('browse')

/** Papers and talks need work already done, so they come after things anyone can start. */
const minor = (o: Opportunity) => o.kind === 'paper' || o.kind === 'talk'

export const NEW_DAYS = 7
export function isNew(o: Opportunity, now: Date): boolean {
  return !!o.first_seen_at && now.getTime() - time(o.first_seen_at) < NEW_DAYS * DAY
}

/** Closing soon and new first, then open, upcoming and undated; lists to browse last. */
export function rankOpportunities(list: Opportunity[], profile: Profile | null, now: Date): Opportunity[] {
  const order: Record<OppStatus, number> = { open: 0, upcoming: 1, unknown: 2, closed: 3 }
  const when = (o: Opportunity) => time(nextDate(o, now)?.at) || Infinity
  return [...list].sort(
    (a, b) =>
      Number(closingSoon(b, now)) - Number(closingSoon(a, now)) ||
      Number(isNew(b, now)) - Number(isNew(a, now)) ||
      Number(isList(a)) - Number(isList(b)) ||
      order[statusAt(a, now)] - order[statusAt(b, now)] ||
      Number(minor(a)) - Number(minor(b)) ||
      fitReasons(b, profile).length - fitReasons(a, profile).length ||
      when(a) - when(b),
  )
}

export const KIND_LABEL: Record<OppKind, string> = {
  hackathon: 'Hackathon',
  competition: 'Competition',
  research: 'Research',
  paper: 'Call for papers',
  fellowship: 'Fellowship',
  grant: 'Grant',
  scholarship: 'Scholarship',
  startup: 'Startup program',
  open_source: 'Open source program',
  issue: 'Beginner issue',
  course: 'Free course',
  event: 'Event',
  talk: 'Call for talks',
  earn: 'Earn',
  community: 'Community',
  program: 'Program',
  hiring: 'Mass hiring',
}

/** The type filter: a few plain groups instead of sixteen kinds. */
export const GROUPS: { id: string; label: string; kinds: OppKind[] }[] = [
  { id: 'hiring', label: 'Mass hiring', kinds: ['hiring'] },
  { id: 'compete', label: 'Hackathons and contests', kinds: ['hackathon', 'competition'] },
  { id: 'opensource', label: 'Open source', kinds: ['open_source', 'issue'] },
  { id: 'research', label: 'Research', kinds: ['research', 'paper'] },
  { id: 'money', label: 'Fellowships and grants', kinds: ['fellowship', 'grant', 'scholarship', 'program'] },
  { id: 'startup', label: 'Startup programs', kinds: ['startup'] },
  { id: 'learn', label: 'Courses', kinds: ['course'] },
  { id: 'events', label: 'Events and talks', kinds: ['event', 'talk', 'community'] },
  { id: 'earn', label: 'Earn on the side', kinds: ['earn'] },
]

export const STATUS_LABEL: Record<OppStatus, string> = { open: 'Open', upcoming: 'Upcoming', closed: 'Closed', unknown: 'Check site' }

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}
