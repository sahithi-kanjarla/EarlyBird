import { Award, Briefcase, CircleHelp, LayoutGrid, ListChecks, MailSearch, Megaphone, Newspaper, Rocket, ShieldCheck, UserRound, type LucideIcon } from 'lucide-react'
import { systemOf } from '../../shared/job'
import { DEFAULT_FILTERS, type Filters, type Section, type TypeFilter, type Window } from './lib/filter'

export type Page = 'today' | 'jobs' | 'posts' | 'alerts' | 'startups' | 'programs' | 'news' | 'tracker' | 'group' | 'profile' | 'help' | 'privacy'

export interface PageInfo {
  id: Page
  label: string
  icon: LucideIcon
  group: 'main' | 'account' | 'inside' | 'info'
  blurb: string
}

export const PAGES: PageInfo[] = [
  { id: 'today', label: 'Overview', icon: LayoutGrid, group: 'main', blurb: 'What opened since you last looked.' },
  { id: 'jobs', label: 'Jobs', icon: Briefcase, group: 'main', blurb: 'Roles straight from company careers pages.' },
  { id: 'posts', label: 'Hiring posts', icon: Megaphone, group: 'main', blurb: 'Live posts from founders and teams who say they are hiring.' },
  { id: 'alerts', label: 'Jobs from email', icon: MailSearch, group: 'main', blurb: 'Jobs from the alert emails other sites send you. Only in this browser.' },
  { id: 'startups', label: 'Startups', icon: Rocket, group: 'main', blurb: 'Hidden startups: small, quiet, real, with their open roles and founders.' },
  { id: 'programs', label: 'Opportunities', icon: Award, group: 'main', blurb: 'Hackathons, research, grants, open source, courses and events, with who can enter and by when.' },
  { id: 'news', label: 'News', icon: Newspaper, group: 'main', blurb: 'Hiring, funding and new tools, today first.' },
  { id: 'tracker', label: 'Tracker', icon: ListChecks, group: 'main', blurb: 'Jobs you saved and applied to, from saved to offer.' },
  { id: 'group', label: 'Apply to a group', icon: ListChecks, group: 'inside', blurb: 'Opened from the Tracker.' },
  { id: 'profile', label: 'Profile', icon: UserRound, group: 'account', blurb: 'Your locations, roles and skills, used to rank jobs.' },
  { id: 'help', label: 'How it works', icon: CircleHelp, group: 'info', blurb: 'Start, the optional extension, and running your own copy.' },
  { id: 'privacy', label: 'Privacy', icon: ShieldCheck, group: 'info', blurb: 'What is kept where, and how to delete it.' },
]

export interface Route {
  page: Page
  filters: Filters
  /** "#/tracker?answers=<job id>": the Apply Helper asks for answers to a form's questions. */
  answersFor?: string
}

const TYPES: TypeFilter[] = ['all', 'full_time', 'internship', 'new_grad']
const SECTIONS: Section[] = ['all', 'product', 'service', 'unknown']
const WINDOWS: Window[] = [24, 48, 168, 720]

/** Read "#/jobs?hours=48&loc=India&loc=Remote&yc=1&type=internship&q=react". "#/saved" and
 *  "#/jobs?saved" are old links to the Saved page, now part of the tracker. */
export function parseRoute(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?')
  const params = new URLSearchParams(query)
  let page = PAGES.find((p) => p.id === path)?.id ?? 'today'
  const oldSaved = path === 'saved' || (page === 'jobs' && params.has('saved'))
  if (oldSaved) page = 'tracker'
  const hours = Number(params.get('hours')) as Window
  const type = params.get('type') as TypeFilter
  const section = params.get('companies') as Section
  const answers = params.get('answers')
  return {
    page,
    ...(answers && systemOf(answers) && { answersFor: answers }),
    filters: {
      ...DEFAULT_FILTERS,
      query: params.get('q') ?? '',
      places: params.getAll('loc').filter(Boolean),
      yc: params.get('yc') === '1',
      fillable: params.get('fill') === '1',
      remoteOnly: params.get('remote') === '1',
      hours: WINDOWS.includes(hours) ? hours : DEFAULT_FILTERS.hours,
      type: TYPES.includes(type) ? type : 'all',
      section: SECTIONS.includes(section) ? section : 'all',
      show: oldSaved ? 'saved' : 'all',
    },
  }
}

/** Link to the Jobs page with some filters already set. */
export function jobsHref(f: Partial<Filters> = {}): string {
  const p = new URLSearchParams()
  if (f.hours && f.hours !== DEFAULT_FILTERS.hours) p.set('hours', String(f.hours))
  if (f.type && f.type !== 'all') p.set('type', f.type)
  if (f.section && f.section !== 'all') p.set('companies', f.section)
  for (const place of f.places ?? []) p.append('loc', place)
  if (f.yc) p.set('yc', '1')
  if (f.remoteOnly) p.set('remote', '1')
  if (f.fillable) p.set('fill', '1')
  if (f.query) p.set('q', f.query)
  const q = p.toString()
  return `#/jobs${q ? `?${q}` : ''}`
}
