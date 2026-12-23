import { Award, Bookmark, Briefcase, LayoutGrid, ListChecks, MailSearch, Megaphone, Newspaper, Rocket, UserRound, type LucideIcon } from 'lucide-react'
import { DEFAULT_FILTERS, type Filters, type TypeFilter, type Window } from './lib/filter'

export type Page = 'today' | 'jobs' | 'saved' | 'posts' | 'alerts' | 'startups' | 'programs' | 'news' | 'tracker' | 'profile'

export interface PageInfo {
  id: Page
  label: string
  icon: LucideIcon
  group: 'main' | 'account'
  blurb: string
}

export const PAGES: PageInfo[] = [
  { id: 'today', label: 'Overview', icon: LayoutGrid, group: 'main', blurb: 'What opened since you last looked.' },
  { id: 'jobs', label: 'Jobs', icon: Briefcase, group: 'main', blurb: 'Roles straight from company careers pages.' },
  { id: 'posts', label: 'Hiring posts', icon: Megaphone, group: 'main', blurb: 'Live posts from founders and teams who say they are hiring.' },
  { id: 'alerts', label: 'From your alerts', icon: MailSearch, group: 'main', blurb: 'Jobs from the alert emails other sites send you. Only in this browser.' },
  { id: 'saved', label: 'Saved', icon: Bookmark, group: 'main', blurb: 'Jobs you bookmarked, kept in this browser.' },
  { id: 'startups', label: 'Startups', icon: Rocket, group: 'main', blurb: 'Hidden startups: small, quiet, real, with their open roles and founders.' },
  { id: 'programs', label: 'Opportunities', icon: Award, group: 'main', blurb: 'Hackathons, research, grants, open source, courses and events, with who can enter and by when.' },
  { id: 'news', label: 'Tech news', icon: Newspaper, group: 'main', blurb: 'What people in tech are talking about, AI first, day by day.' },
  { id: 'tracker', label: 'Tracker', icon: ListChecks, group: 'main', blurb: 'Saved, applied, interview and offer stages in one board.' },
  { id: 'profile', label: 'Profile', icon: UserRound, group: 'account', blurb: 'Your locations, roles and skills, used to rank jobs.' },
]

export interface Route {
  page: Page
  filters: Filters
}

const TYPES: TypeFilter[] = ['all', 'full_time', 'internship', 'new_grad']
const WINDOWS: Window[] = [24, 48, 168, 720]

/** Read "#/jobs?hours=48&loc=India&loc=Remote&yc=1&type=internship&q=react". "#/jobs?saved" is the old Saved link. */
export function parseRoute(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?')
  const params = new URLSearchParams(query)
  let page = PAGES.find((p) => p.id === path)?.id ?? 'today'
  if (page === 'jobs' && params.has('saved')) page = 'saved'
  const hours = Number(params.get('hours')) as Window
  const type = params.get('type') as TypeFilter
  return {
    page,
    filters: {
      ...DEFAULT_FILTERS,
      query: params.get('q') ?? '',
      places: params.getAll('loc').filter(Boolean),
      yc: params.get('yc') === '1',
      remoteOnly: params.get('remote') === '1',
      hours: WINDOWS.includes(hours) ? hours : DEFAULT_FILTERS.hours,
      type: TYPES.includes(type) ? type : 'all',
      show: page === 'saved' ? 'saved' : 'all',
    },
  }
}

/** Link to the Jobs page with some filters already set. */
export function jobsHref(f: Partial<Filters> = {}): string {
  const p = new URLSearchParams()
  if (f.hours && f.hours !== DEFAULT_FILTERS.hours) p.set('hours', String(f.hours))
  if (f.type && f.type !== 'all') p.set('type', f.type)
  for (const place of f.places ?? []) p.append('loc', place)
  if (f.yc) p.set('yc', '1')
  if (f.remoteOnly) p.set('remote', '1')
  if (f.query) p.set('q', f.query)
  const q = p.toString()
  return `#/jobs${q ? `?${q}` : ''}`
}
