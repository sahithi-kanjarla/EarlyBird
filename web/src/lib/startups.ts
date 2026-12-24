import type { Profile } from './profile'
import type { Feed, Job } from '../types'
import { useEffect, useState } from 'react'
import { dataUrl, load, useDataFile, type DataState } from './datafile'
import { wantedDomains } from './match'
import { namesPlace } from './places'
import { RULES } from './rules'

export interface StartupSource {
  kind: 'news' | 'sec' | 'portfolio' | 'producthunt' | 'discovery'
  publisher: string
  url: string
  title?: string
  date?: string
}

export interface Founder {
  name: string
  url?: string
}

export interface Round {
  id: string
  round: string
  amount_usd?: number
  amount_text?: string
  investors?: string[]
  announced_at?: string
  sources: StartupSource[]
  verification: Verification
}

export type Verification = 'verified' | 'likely' | 'unconfirmed'

export interface Startup {
  id: string
  name: string
  website?: string
  one_liner?: string
  location?: string
  region: string
  stage?: string
  total_raised_usd?: number
  rounds?: Round[]
  team_size?: number
  founders?: Founder[]
  batch?: string
  tags?: string[]
  sources: StartupSource[]
  verification: Verification
  coverage?: number
  famous?: boolean
  company_id?: string // the company in the jobs feed, when we check its jobs
  board?: { ats: string; slug: string; url?: string; matched_by?: 'name' }
  open_roles?: number
  first_seen_at?: string
  /** Came with the first read of a whole list: new to us, not news. */
  baseline?: boolean
  last_activity_at?: string
  hidden_score: number
  hidden: boolean
  hidden_reasons?: string[]
}

export interface StartupsFile {
  generated_at: string
  count: number
  /** How many more startups are in startups_older.json. */
  older?: number
  sources: Record<string, number>
  problems?: string[]
  startups: Startup[]
}

export type StartupsState = DataState<StartupsFile>

const SAMPLE_URL = new URL('../../sample-data/startups.json', import.meta.url).href

/** data/startups.json, or the bundled fictional sample when the pipeline has not made one. */
export const useStartups = () => useDataFile<StartupsFile>('startups.json', SAMPLE_URL)

/** A company we check that has jobs for this region (hiring_companies.json). */
export interface HiringCompany {
  id: string
  name: string
  website?: string | null
  board?: string | null
  verified: boolean
  roles: number
  added?: string | null
}

export interface HiringFile {
  generated_at: string
  companies: HiringCompany[]
}

export type LazyFile<T> = { status: 'off' | 'loading' | 'missing' | 'error' } | { status: 'ready'; data: T }

/** A pipeline file fetched only once `wanted` is true, and then kept. */
export function useLazyFile<T>(name: string, wanted: boolean): LazyFile<T> {
  const [state, setState] = useState<LazyFile<T>>({ status: 'off' })
  useEffect(() => {
    if (!wanted) return
    let live = true
    load<T>(dataUrl(name))
      .then((data) => live && setState(data ? { status: 'ready', data } : { status: 'missing' }))
      .catch(() => live && setState({ status: 'error' }))
    return () => {
      live = false
    }
  }, [name, wanted])
  return wanted && state.status === 'off' ? { status: 'loading' } : state
}

export interface Sections<T> {
  today: T[]
  week: T[]
  older: T[]
}

const DAY = 86_400_000

/** New in the last 24 hours, in the last 7 days, and everything else, newest first. Items keep
 *  their order within the same day. `since` gives an item's date, or null when it is not news. */
export function byAge<T>(list: T[], now: Date, since: (x: T) => string | null | undefined, found = since): Sections<T> {
  const out: Sections<T> = { today: [], week: [], older: [] }
  for (const x of list) {
    const at = since(x)
    const age = at ? now.getTime() - new Date(at).getTime() : Infinity
    ;(age <= DAY ? out.today : age <= 7 * DAY ? out.week : out.older).push(x)
  }
  const day = (x: T) => (found(x) ?? '').slice(0, 10)
  const newest = (a: T, b: T) => day(b).localeCompare(day(a))
  out.week.sort(newest)
  out.older.sort(newest)
  return out
}

export const newSince = (s: Startup) => (s.baseline ? null : s.first_seen_at)

export const nameKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|limited|pvt|private|corp|technologies|technology)\b\.?/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** The profile's never-hidden names win over the pipeline's score (PRD 6.7). */
export function applyProfile(list: Startup[], profile: Profile | null): Startup[] {
  const skip = new Set((profile?.company_preferences.skip_as_hidden ?? []).map(nameKey).filter(Boolean))
  if (!skip.size) return list
  return list.map((s) =>
    skip.has(nameKey(s.name)) || skip.has(s.id)
      ? { ...s, hidden: false, hidden_reasons: [...(s.hidden_reasons ?? []).filter((r) => r !== 'on your never-hidden list'), 'on your never-hidden list'] }
      : s,
  )
}

export type StageFilter = 'all' | 'early' | 'seed' | 'series_a_b'

export interface StartupFilters {
  places: string[] // any of these; none means anywhere
  yc: boolean
  stage: StageFilter
  hiddenOnly: boolean
  hiringOnly: boolean
  query: string
}

export const DEFAULT_STARTUP_FILTERS: StartupFilters = { places: [], yc: false, stage: 'all', hiddenOnly: false, hiringOnly: false, query: '' }

const STAGES: Record<StageFilter, (s?: string) => boolean> = {
  all: () => true,
  early: (s) => !s || s === 'early' || s === 'pre_seed' || s === 'angel',
  seed: (s) => s === 'seed' || s === 'pre_series_a',
  series_a_b: (s) => s === 'series_a' || s === 'pre_series_b' || s === 'series_b',
}

export function isHiring(s: Startup): boolean {
  return !!s.open_roles || !!s.tags?.includes('Hiring')
}

export const isYc = (s: { batch?: string }) => !!s.batch?.startsWith('YC ')

/** Is the startup in this place? Its region counts too: some sources give only that. */
export function inPlace(s: Startup, place: string): boolean {
  return s.region === place.trim().toLowerCase() || namesPlace(s.location ?? '', place)
}

/** Its page in YC's own directory, the place to look when we can't read a careers page. */
export function ycPage(s: Startup): string | undefined {
  return s.sources.find((x) => x.url.startsWith('https://www.ycombinator.com/companies/'))?.url
}

export function filterStartups(list: Startup[], f: StartupFilters): Startup[] {
  const q = f.query.trim().toLowerCase()
  return list.filter((s) => {
    if (f.hiddenOnly && !s.hidden) return false
    if (f.hiringOnly && !isHiring(s)) return false
    if (f.yc && !isYc(s)) return false
    if (f.places.length && !f.places.some((p) => inPlace(s, p))) return false
    if (!STAGES[f.stage](s.stage)) return false
    if (q && !`${s.name} ${s.website ?? ''} ${s.one_liner ?? ''} ${(s.tags ?? []).join(' ')} ${s.location ?? ''}`.toLowerCase().includes(q)) return false
    return true
  })
}

/** India first when the profile's places are in India (her rule: good Indian startups equally welcome). */
export function prefersIndia(profile: Profile | null): boolean {
  const relocate = profile?.locations.open_to_relocate
  const places = [...(profile?.locations.preferred ?? []), ...(Array.isArray(relocate) ? relocate : [])].join(' ').toLowerCase()
  return /india|bengaluru|bangalore|hyderabad|pune|mumbai|delhi|chennai|gurgaon|gurugram|noida/.test(places)
}

export function rankStartups(list: Startup[], profile: Profile | null): Startup[] {
  const india = prefersIndia(profile)
  const fields = profile ? wantedDomains(profile).map((k) => RULES.domains[k].pattern) : []
  const cities = profile?.locations.preferred.filter((c) => !/^(remote|india)$/i.test(c.trim())) ?? []
  // The fields the reader likes count twice, their cities once.
  const fits = new Map(
    list.map((s) => {
      const about = `${s.name} ${s.one_liner ?? ''} ${(s.tags ?? []).join(' ')}`
      return [s, (fields.some((re) => re.test(about)) ? 2 : 0) + (cities.some((c) => namesPlace(s.location ?? '', c)) ? 1 : 0)]
    }),
  )
  return [...list].sort(
    (a, b) =>
      Number(b.hidden) - Number(a.hidden) ||
      (india ? Number(b.region === 'india') - Number(a.region === 'india') : 0) ||
      fits.get(b)! - fits.get(a)! ||
      b.hidden_score - a.hidden_score ||
      Number(isHiring(b)) - Number(isHiring(a)) ||
      a.name.localeCompare(b.name),
  )
}

/** The startup's jobs in the current feed (it is a company we check). */
export function jobsOf(s: Startup, feed: Feed): Job[] {
  if (s.id.startsWith('name:') || s.board?.matched_by === 'name') return []
  const id = s.company_id ?? s.id
  return feed.jobs.filter((j) => j.company_id === id)
}

export function money(usd?: number): string {
  if (!usd) return ''
  if (usd >= 1e9) return `$${(usd / 1e9).toFixed(1)}B`
  if (usd >= 1e6) return `$${(usd / 1e6).toFixed(usd >= 1e7 ? 0 : 1)}M`
  return `$${Math.round(usd / 1e3)}K`
}

/** "Rs 20 Cr" -> "₹20 crore", "$27 Mn" -> "$27 million". */
export function plainAmount(text: string): string {
  return text
    .replace(/^(?:Rs\.?|INR)\s*/i, '₹')
    .replace(/\s*\b(?:cr|crores?)\b\.?/i, ' crore')
    .replace(/\s*(?:\bmn\b|(?<=\d)m\b|\bmillion\b)/i, ' million')
    .replace(/\s*(?:\bbn\b|(?<=\d)b\b|\bbillion\b)/i, ' billion')
}

export const STAGE_LABEL: Record<string, string> = {
  early: 'Early stage',
  growth: 'Growth stage',
  angel: 'Angel',
  pre_seed: 'Pre-seed',
  seed: 'Seed',
  pre_series_a: 'Pre-Series A',
  series_a: 'Series A',
  pre_series_b: 'Pre-Series B',
  series_b: 'Series B',
  series_c: 'Series C',
  series_d: 'Series D',
  series_e: 'Series E',
  round: 'Funding round',
  bridge: 'Bridge',
  debt: 'Debt',
}

export const VERIFY_TEXT: Record<Verification, string> = {
  verified: 'Verified: a filing or the investor’s own portfolio page',
  likely: 'Likely: reported by two or more news sites',
  unconfirmed: 'Unconfirmed: one news report',
}
