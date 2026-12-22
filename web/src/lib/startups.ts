import { useEffect, useState } from 'react'
import type { Profile } from './profile'
import type { Feed, Job } from '../types'
import { FEED_URL } from './config'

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
  board?: { ats: string; slug: string; url?: string; matched_by?: 'name' }
  open_roles?: number
  first_seen_at?: string
  last_activity_at?: string
  hidden_score: number
  hidden: boolean
  hidden_reasons?: string[]
}

export interface StartupsFile {
  generated_at: string
  count: number
  sources: Record<string, number>
  problems?: string[]
  startups: Startup[]
}

export type StartupsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: StartupsFile; sample: boolean }

const startupsUrl = () => new URL('startups.json', new URL(FEED_URL, window.location.href)).href
const SAMPLE_URL = new URL('../../sample-data/startups.json', import.meta.url).href

async function load(url: string): Promise<StartupsFile | null> {
  const r = await fetch(url, { cache: 'no-cache' })
  if (r.status === 404) return null
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  try {
    return (await r.json()) as StartupsFile
  } catch {
    return null // an HTML fallback page: not generated yet
  }
}

/** data/startups.json, or the bundled fictional sample when the pipeline has not made one. */
export function useStartups(): StartupsState {
  const [state, setState] = useState<StartupsState>({ status: 'loading' })
  useEffect(() => {
    let live = true
    ;(async () => {
      const real = await load(startupsUrl())
      const data = real ?? (await load(SAMPLE_URL))
      if (!data) throw new Error('no startups file')
      if (live) setState({ status: 'ready', data, sample: !real })
    })().catch((e: Error) => live && setState({ status: 'error', message: e.message }))
    return () => {
      live = false
    }
  }, [])
  return state
}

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

export type Region = 'all' | 'india' | 'us' | 'europe' | 'other'
export type StageFilter = 'all' | 'early' | 'seed' | 'series_a_b'

export interface StartupFilters {
  region: Region
  stage: StageFilter
  hiddenOnly: boolean
  hiringOnly: boolean
  query: string
}

export const DEFAULT_STARTUP_FILTERS: StartupFilters = { region: 'all', stage: 'all', hiddenOnly: true, hiringOnly: false, query: '' }

const STAGES: Record<StageFilter, (s?: string) => boolean> = {
  all: () => true,
  early: (s) => !s || s === 'pre_seed' || s === 'angel',
  seed: (s) => s === 'seed' || s === 'pre_series_a',
  series_a_b: (s) => s === 'series_a' || s === 'pre_series_b' || s === 'series_b',
}

export function isHiring(s: Startup): boolean {
  return !!s.open_roles || !!s.tags?.includes('Hiring')
}

export function filterStartups(list: Startup[], f: StartupFilters): Startup[] {
  const q = f.query.trim().toLowerCase()
  return list.filter((s) => {
    if (f.hiddenOnly && !s.hidden) return false
    if (f.hiringOnly && !isHiring(s)) return false
    if (f.region !== 'all' && (f.region === 'other' ? ['india', 'us', 'europe'].includes(s.region) : s.region !== f.region)) return false
    if (!STAGES[f.stage](s.stage)) return false
    if (q && !`${s.name} ${s.one_liner ?? ''} ${(s.tags ?? []).join(' ')} ${s.location ?? ''}`.toLowerCase().includes(q)) return false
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
  return [...list].sort(
    (a, b) =>
      Number(b.hidden) - Number(a.hidden) ||
      (india ? Number(b.region === 'india') - Number(a.region === 'india') : 0) ||
      b.hidden_score - a.hidden_score ||
      Number(isHiring(b)) - Number(isHiring(a)) ||
      a.name.localeCompare(b.name),
  )
}

/** The startup's jobs in the current feed (it is a company we check). */
export function jobsOf(s: Startup, feed: Feed): Job[] {
  if (s.id.startsWith('name:') || s.board?.matched_by === 'name') return []
  return feed.jobs.filter((j) => j.company_id === s.id)
}

export function money(usd?: number): string {
  if (!usd) return ''
  if (usd >= 1e9) return `$${(usd / 1e9).toFixed(1)}B`
  if (usd >= 1e6) return `$${(usd / 1e6).toFixed(usd >= 1e7 ? 0 : 1)}M`
  return `$${Math.round(usd / 1e3)}K`
}

export const STAGE_LABEL: Record<string, string> = {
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
