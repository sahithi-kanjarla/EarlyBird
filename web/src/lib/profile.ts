// The user's profile, the same shape as profile/profile.yaml (pipeline/profile.py).
// Kept in this browser's localStorage; import and export as YAML.
import { useCallback, useEffect, useState } from 'react'
import { RULES } from './rules'

export interface WatchItem {
  name: string
  website?: string
  careers_url?: string
}

export interface Profile {
  name: string
  grad_year: number | null
  degree: string
  cgpa: string
  home_city: string
  locations: { preferred: string[]; open_to_relocate: string[] | boolean; relocate_if_pay_at_least: string }
  remote: { prefer: string[]; accept: string[]; reject: string[] }
  roles: { primary: string[]; also_fine: string[]; only_if_fresher_friendly: string[] }
  types_wanted: string[]
  dealbreakers: { company_type: string[]; role_keywords: string[]; experience_required_for: string[] }
  company_preferences: {
    product_only: boolean
    stage_preference: string[]
    funding_signal: string[]
    push_down: string[]
    best_fit_domains: string[]
    skip_as_hidden: string[]
  }
  pay_floor: string
  pay_great: string
  skills: string[]
  experience: unknown
  links: unknown
  incubators_to_track: string[]
  watchlist: WatchItem[]
}

export const EMPTY_PROFILE: Profile = {
  name: '',
  grad_year: null,
  degree: '',
  cgpa: '',
  home_city: '',
  locations: { preferred: [], open_to_relocate: false, relocate_if_pay_at_least: '' },
  remote: { prefer: [], accept: [], reject: [] },
  roles: { primary: [], also_fine: [], only_if_fresher_friendly: [] },
  types_wanted: [],
  dealbreakers: { company_type: [], role_keywords: [], experience_required_for: [] },
  company_preferences: { product_only: false, stage_preference: [], funding_signal: [], push_down: [], best_fit_domains: [], skip_as_hidden: [] },
  pay_floor: '',
  pay_great: '',
  skills: [],
  experience: [],
  links: {},
  incubators_to_track: [],
  watchlist: [],
}

const KNOWN = new Set(Object.keys(EMPTY_PROFILE))

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})

/** null -> [], "x" -> ["x"], [{name: x}] -> ["x"]; blanks dropped. */
export function asList(v: unknown): string[] {
  if (v === null || v === undefined || v === false) return []
  const items = Array.isArray(v) ? v : typeof v === 'object' ? Object.values(v as Obj) : [v]
  return items
    .map((x) => (x && typeof x === 'object' ? String((x as Obj).name ?? (x as Obj).title ?? '') : String(x)).trim())
    .filter(Boolean)
}

function payText(v: unknown): string {
  if (v === null || v === undefined || v === '') return ''
  if (typeof v === 'object') {
    const o = v as Obj
    const amount = o.amount ?? o.min
    if (amount === undefined) return ''
    const per = String(o.interval ?? '').toLowerCase().startsWith('month') ? ' per month' : ''
    return `${String(o.currency ?? 'INR').toUpperCase()} ${amount}${per}`
  }
  return String(v)
}

/** Turn whatever a profile.yaml holds into a full Profile. Returns notes on unknown fields. */
export function normalizeProfile(data: unknown): { profile: Profile; notes: string[] } {
  const d = obj(data)
  const loc = obj(d.locations)
  const rem = obj(d.remote)
  const roles = obj(d.roles)
  const deal = obj(d.dealbreakers)
  const cp = obj(d.company_preferences)
  const reloc = loc.open_to_relocate
  const notes = Object.keys(d)
    .filter((k) => !KNOWN.has(k) && k !== 'writing_rules_file')
    .map((k) => `ignored unknown field "${k}"`)
  const profile: Profile = {
    name: String(d.name ?? ''),
    grad_year: Number.isFinite(Number(d.grad_year)) && d.grad_year !== null && d.grad_year !== '' ? Number(d.grad_year) : null,
    degree: String(d.degree ?? ''),
    cgpa: d.cgpa === null || d.cgpa === undefined ? '' : String(d.cgpa),
    home_city: String(d.home_city ?? ''),
    locations: {
      preferred: asList(loc.preferred),
      open_to_relocate: typeof reloc === 'boolean' ? reloc : asList(reloc),
      relocate_if_pay_at_least: payText(loc.relocate_if_pay_at_least),
    },
    remote: { prefer: asList(rem.prefer), accept: asList(rem.accept), reject: asList(rem.reject) },
    roles: { primary: asList(roles.primary), also_fine: asList(roles.also_fine), only_if_fresher_friendly: asList(roles.only_if_fresher_friendly) },
    types_wanted: asList(d.types_wanted),
    dealbreakers: {
      company_type: asList(deal.company_type),
      role_keywords: asList(deal.role_keywords),
      experience_required_for: asList(deal.experience_required_for),
    },
    company_preferences: {
      product_only: cp.product_only === true,
      stage_preference: asList(cp.stage_preference),
      funding_signal: asList(cp.funding_signal),
      push_down: asList(cp.push_down),
      best_fit_domains: asList(cp.best_fit_domains),
      skip_as_hidden: asList(cp.skip_as_hidden),
    },
    pay_floor: payText(d.pay_floor),
    pay_great: payText(d.pay_great),
    skills: asList(d.skills),
    experience: d.experience ?? [],
    links: d.links ?? {},
    incubators_to_track: asList(d.incubators_to_track),
    watchlist: (Array.isArray(d.watchlist) ? d.watchlist : [])
      .map((w) => obj(w))
      .filter((w) => w.name || w.careers_url)
      .map((w) => ({ name: String(w.name ?? ''), website: w.website ? String(w.website) : undefined, careers_url: w.careers_url ? String(w.careers_url) : undefined })),
  }
  return { profile, notes }
}

// ---------- pay ----------

const PAY = /(inr|rs\.?|₹|usd|\$|eur|€|gbp|£)?\s*(\d+(?:\.\d+)?)\s*(lpa|lakhs?|l|k|cr|crores?|m)?\s*(inr|usd|eur|gbp)?/i
const SYMBOL: Record<string, string> = { '₹': 'INR', rs: 'INR', 'rs.': 'INR', $: 'USD', '€': 'EUR', '£': 'GBP' }
const UNIT: Record<string, number> = { lpa: 1e5, lakh: 1e5, lakhs: 1e5, l: 1e5, k: 1e3, cr: 1e7, crore: 1e7, crores: 1e7, m: 1e6 }

/** Yearly INR from "7 LPA", "INR 700000", "$90k", "₹10L". A bare INR number under 1000 means lakhs. */
export function parsePay(text: string | number | null | undefined): number | null {
  if (text === null || text === undefined || text === '' || text === 0) return null
  const s = String(text).replace(/,/g, '')
  const m = PAY.exec(s)
  if (!m) return null
  const num = Number(m[2])
  const cur = (m[1] ?? m[4] ?? 'INR').toLowerCase()
  const currency = SYMBOL[cur] ?? cur.toUpperCase()
  const unit = (m[3] ?? '').toLowerCase()
  let mult = UNIT[unit] ?? 1
  if (!unit && currency === 'INR' && num < 1000) mult = 1e5
  const perMonth = /per month|\/\s*month|monthly/i.test(s) ? 12 : 1
  return num * mult * (RULES.fxToInr[currency] ?? 1) * perMonth
}

export const lakh = (inr: number) => `${Math.round((inr / 1e5) * 10) / 10} LPA`

/** No work experience listed (internships aside). */
export function isFresher(p: Profile): boolean {
  const exp = p.experience
  if (!exp || (Array.isArray(exp) && exp.length === 0)) return true
  const items = Array.isArray(exp) ? exp : [exp]
  return items.every((x) => JSON.stringify(x).toLowerCase().includes('intern'))
}

/** True when the profile says anything that matching can use. */
export function hasPreferences(p: Profile): boolean {
  return p.roles.primary.length + p.roles.also_fine.length + p.skills.length + p.locations.preferred.length > 0
}

// ---------- YAML ----------

export async function parseProfileYaml(text: string): Promise<{ profile: Profile; notes: string[] }> {
  const { parse } = await import('yaml')
  const data = parse(text)
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Expected fields like "name:" and "roles:" at the top level.')
  return normalizeProfile(data)
}

export async function profileToYaml(p: Profile): Promise<string> {
  const { stringify } = await import('yaml')
  const out: Obj = { ...p }
  if (out.grad_year === null) delete out.grad_year
  if (out.cgpa === '') out.cgpa = null
  return '# JobScoop profile. Import it on the Profile page, or use it as profile/profile.yaml.\n' + stringify(out, { lineWidth: 0 })
}

// ---------- storage ----------

const KEY = 'jobscoop:profile'

export function loadStoredProfile(): Profile | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? normalizeProfile(JSON.parse(raw)).profile : null
  } catch {
    return null
  }
}

export interface ProfileStore {
  profile: Profile | null
  save: (p: Profile) => void
  clear: () => void
}

export function useProfile(): ProfileStore {
  const [profile, setProfile] = useState<Profile | null>(loadStoredProfile)
  useEffect(() => {
    if (profile) localStorage.setItem(KEY, JSON.stringify(profile))
    else localStorage.removeItem(KEY)
  }, [profile])
  const save = useCallback((p: Profile) => setProfile(p), [])
  const clear = useCallback(() => setProfile(null), [])
  return { profile, save, clear }
}
