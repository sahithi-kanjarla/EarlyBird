import { useDataFile, type DataState } from './datafile'
import { interests, onlyForCoders, roleFor, type Interest } from './interests'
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
  deadline_text?: string // the official page's own sentence behind the deadline or status
  note?: string
  source?: string
  checked_at?: string // when the official page last answered
  always?: boolean // there all year, such as a free course
  unconfirmed?: string // why the status could not be confirmed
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
/** After this many days without a look at the official page, "open" is no longer claimed. */
export const CHECK_DAYS = 7

const time = (iso?: string) => (iso ? new Date(iso).getTime() : NaN)

/** Status as of `now` (the file may be a day old: a deadline can pass in between). */
export function statusAt(o: Opportunity, now: Date): OppStatus {
  const t = now.getTime()
  if (o.deadline && time(o.deadline) < t) return 'closed'
  if (o.ends_at && !o.deadline && time(o.ends_at) < t) return 'closed'
  if (o.opens_at && time(o.opens_at) > t) return 'upcoming'
  if (o.opens_at && o.deadline) return 'open'
  if (o.starts_at && o.ends_at && time(o.starts_at) <= t) return 'open'
  // "Open" with no date ahead is only as good as the last look at the page.
  if (o.status === 'open' && !o.deadline && o.kind !== 'issue' && !(t - time(o.checked_at) < CHECK_DAYS * DAY)) return 'unknown'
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

/** What the item is about, in words the roles can be compared with. */
const about = (o: Opportunity) => [KIND_LABEL[o.kind], o.name, o.what, ...o.tags].join(' ').replace(/_/g, ' ')

const CONTESTS: OppKind[] = ['competition', 'hackathon', 'issue', 'open_source']

/** Why this fits the profile, as short reasons ("Backend Engineer", "Python"). Empty means no signal. */
export function fitReasons(o: Opportunity, profile: Profile | null, roles: Interest[] = interests(profile)): string[] {
  if (!profile) return []
  // A contest about code or data is not for someone whose roles have neither, whatever its subject.
  const role = CONTESTS.includes(o.kind) && onlyForCoders(about(o), roles) ? null : roleFor(about(o), roles)
  const mine = new Map(profile.skills.map((s) => [canonSkill(s).toLowerCase(), canonSkill(s)]))
  const out = [...(role ? [role] : []), ...o.tags.flatMap((t) => mine.get(t) ?? [])]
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

/** Still studying: graduates this summer or later. */
export function isStudent(profile: Profile | null, now: Date): boolean {
  const year = profile?.grad_year
  return !!year && (year > now.getFullYear() || (year === now.getFullYear() && now.getMonth() < 6))
}

/** The reader can enter, as far as anyone says: they live in India and, for programs that take
 *  enrolled students only, are still studying. */
export function canEnter(o: Opportunity, profile: Profile | null, now: Date = new Date()): boolean {
  return (o.grad_ok !== false || isStudent(profile, now)) && o.india_ok !== false && !farAway(o, profile) && (o.kind !== 'issue' || fitsSkills(o, profile))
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

/** The order of the page: what you can act on first, what is over last. */
const STATUS_ORDER: OppStatus[] = ['open', 'upcoming', 'unknown', 'closed']

/** How well it fits and how much it can't wait. The role counts most, then skills and places. */
function points(o: Opportunity, profile: Profile | null, roles: Interest[], now: Date): number {
  const reasons = fitReasons(o, profile, roles)
  const role = reasons.some((r) => roles.some((i) => i.role === r))
  // Coding contests are of no use to someone who wants HR or design work.
  const other = !role && o.kind !== 'hiring' && onlyForCoders(about(o), roles) ? 5 : 0
  return (role ? 3 : 0) + reasons.length - other + (closingSoon(o, now) ? 2 : 0) + (isNew(o, now) ? 1 : 0) - (minor(o) ? 3 : 0)
}

/** Open first, closed last. Inside each group, what fits the profile best and closes soonest;
 *  lists to browse come after single opportunities. */
export function rankOpportunities(list: Opportunity[], profile: Profile | null, now: Date): Opportunity[] {
  const roles = interests(profile)
  const rows = list.map((o) => ({ o, status: STATUS_ORDER.indexOf(statusAt(o, now)), points: points(o, profile, roles, now), when: time(nextDate(o, now)?.at) || Infinity }))
  return rows.sort((a, b) => a.status - b.status || Number(isList(a.o)) - Number(isList(b.o)) || b.points - a.points || (a.when === b.when ? 0 : a.when - b.when)).map((r) => r.o)
}

/** The page's sections. `sub` says what the status rests on. */
export const SECTIONS: { status: OppStatus; title: string; sub: string }[] = [
  { status: 'open', title: 'Open now', sub: "We checked these on the official page or list. If a card does not say who can enter or what it costs, look on its page." },
  { status: 'upcoming', title: 'Coming up', sub: 'Not started yet. Save the date.' },
  { status: 'unknown', title: 'Maybe open', sub: 'We could not confirm these. Look at the official page.' },
  { status: 'closed', title: 'Closed', sub: 'Over for now. Many come back every year.' },
]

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
  hiring: 'Fresher hiring drive',
}

/** The type filter: a few plain groups instead of sixteen kinds. */
export const GROUPS: { id: string; label: string; kinds: OppKind[] }[] = [
  { id: 'hiring', label: 'Fresher hiring drives', kinds: ['hiring'] },
  { id: 'compete', label: 'Hackathons and contests', kinds: ['hackathon', 'competition'] },
  { id: 'opensource', label: 'Open source', kinds: ['open_source', 'issue'] },
  { id: 'research', label: 'Research', kinds: ['research', 'paper'] },
  { id: 'money', label: 'Fellowships and grants', kinds: ['fellowship', 'grant', 'scholarship', 'program'] },
  { id: 'startup', label: 'Startup programs', kinds: ['startup'] },
  { id: 'learn', label: 'Courses', kinds: ['course'] },
  { id: 'events', label: 'Events and talks', kinds: ['event', 'talk', 'community'] },
  { id: 'earn', label: 'Earn on the side', kinds: ['earn'] },
]

export const STATUS_LABEL: Record<OppStatus, string> = { open: 'Open', upcoming: 'Upcoming', closed: 'Closed', unknown: 'Not confirmed' }

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}
