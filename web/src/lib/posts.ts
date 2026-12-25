// LinkedIn and X helpers. No scraping and no requests to LinkedIn or X from our code:
// search links open in the user's own logged-in browser, and pasted posts are read here.
import { useCallback, useEffect, useState } from 'react'
import type { CompanyInfo, Feed, Job } from '../types'
import { titleKeys } from './match'
import { isFresher, type Profile } from './profile'
import { namesOf } from './places'
import { norm } from './rules'

export interface SearchLink {
  site: 'linkedin' | 'x'
  role: string
  url: string
}

/** What the user picked above the links. */
export interface SearchOptions {
  days?: 1 | 7
  place?: string // one of `searchPlaces`; empty means all of them
  entry?: boolean // only posts that say they are for this person's level
}

/** Spaces as %20, the way LinkedIn writes its own addresses. */
const query = (o: Record<string, string>) =>
  Object.entries(o)
    .map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/'/g, '%27')}`)
    .join('&')

/** LinkedIn post search, newest first (the same address LinkedIn's own filters build). */
export function linkedinUrl(keywords: string, days: 1 | 7 = 1): string {
  return `https://www.linkedin.com/search/results/content/?${query({ datePosted: days === 1 ? '"past-24h"' : '"past-week"', keywords, origin: 'FACETED_SEARCH', sortBy: '"date_posted"' })}`
}

export function xUrl(q: string): string {
  return `https://x.com/search?${query({ q, f: 'live' })}`
}

const quote = (s: string) => `"${s.replace(/"/g, '')}"`
const oneOf = (words: string[]) => (words.length > 1 ? `(${words.join(' OR ')})` : words[0])
const unique = (list: string[]) => list.filter((x, i) => x.trim() && list.findIndex((y) => norm(y) === norm(x)) === i)

/** Places to search in: every city in the profile, plus "Remote" and "India" when they apply. */
export function searchPlaces(p: Profile | null): string[] {
  if (!p) return ['India']
  const out = p.locations.preferred.filter((x) => norm(x) !== 'remote')
  if (p.locations.preferred.some((x) => norm(x) === 'remote') || (!out.length && p.remote.accept.length)) out.push('Remote')
  const move = p.locations.open_to_relocate
  if (move === true || (Array.isArray(move) && move.some((x) => norm(x) === 'india'))) out.push('India')
  return out.length ? unique(out) : ['India']
}

/** Every name a post may use for these places: Bengaluru is as often written Bangalore. */
const placeWords = (places: string[]) => oneOf(unique(places.flatMap(namesOf)).map((x) => (/\s/.test(x) ? quote(x) : x)))

/** How the person hiring words it; "X is hiring" is mostly people passing jobs on. */
const FIRST_PERSON = `(${["we're hiring", 'we are hiring', "I'm hiring"].map(quote).join(' OR ')})`

/** A role as posts spell it: "Founder's Office" is also written "Founders Office". */
export function roleWords(role: string): string {
  const plain = role.trim().replace(/[’‘`]/g, "'")
  return oneOf(unique([plain, plain.replace(/'/g, '')]).map(quote))
}

/** Every role in the profile, in its order. No cap: the last one added counts as much as the first. */
export function wantedRoles(p: Profile | null): string[] {
  return p ? unique([...p.roles.primary, ...p.roles.also_fine, ...p.roles.only_if_fresher_friendly]) : []
}

/** Words for the level the profile asks for, or null for someone with experience. */
export function levelSearch(p: Profile | null): { label: string; words: string } | null {
  const types = p?.types_wanted ?? []
  if (types.length && types.every((t) => t === 'internship')) return { label: 'internships', words: '(intern OR internship)' }
  if (p && !isFresher(p)) return null
  const intern = !types.length || types.includes('internship')
  return { label: intern ? 'freshers and interns' : 'freshers', words: `(fresher OR "new grad" OR "entry level"${intern ? ' OR intern' : ''})` }
}

/** One LinkedIn and one X search per role in the profile. Without roles, one example role. */
export function searchLinks(p: Profile | null, { days = 1, place = '', entry = false }: SearchOptions = {}): SearchLink[] {
  const roles = wantedRoles(p)
  const near = placeWords(place ? [place] : searchPlaces(p))
  const level = entry ? levelSearch(p)?.words : undefined
  return (roles.length ? roles : ['Software Engineer']).flatMap((role) => [
    { site: 'linkedin', role, url: linkedinUrl([FIRST_PERSON, roleWords(role), level, near].filter(Boolean).join(' '), days) },
    { site: 'x', role, url: xUrl([`(hiring OR ${quote("we're hiring")})`, roleWords(role), level, near, '-filter:replies'].filter(Boolean).join(' ')) },
  ])
}

// ---------- reading a pasted post ----------

export interface ParsedPost {
  companies: string[] // name guesses, best first
  domains: string[] // company websites found in links
  boards: { ats: string; slug: string }[] // job board links found
  role: string | null
  source: 'linkedin' | 'x' | 'other'
  url: string | null
}

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi
const SKIP_HOSTS = /(^|\.)(linkedin\.com|lnkd\.in|x\.com|twitter\.com|t\.co|bit\.ly|tinyurl\.com|forms\.gle|docs\.google\.com|wa\.me|calendly\.com|youtube\.com|instagram\.com|facebook\.com|medium\.com|github\.com)$/i
const BOARD_RE: [string, RegExp][] = [
  ['greenhouse', /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/([\w-]+)/i],
  ['lever', /jobs(?:\.eu)?\.lever\.co\/([\w.-]+)/i],
  ['ashby', /jobs\.ashbyhq\.com\/([\w.%-]+)/i],
  ['gem', /jobs\.gem\.com\/([\w-]+)/i],
  ['keka', /([\w-]+)\.keka\.com\/careers/i],
  ['workable', /apply\.workable\.com\/([\w-]+)/i],
  ['smartrecruiters', /jobs\.smartrecruiters\.com\/([\w-]+)/i],
]
/** The job board a link points to, if it is one. */
export function board(link: string): { ats: string; slug: string } | null {
  for (const [ats, re] of BOARD_RE) {
    const slug = re.exec(link)?.[1]
    if (slug) return { ats, slug: decodeURIComponent(slug).toLowerCase() }
  }
  return null
}

const NAME = "([A-Z][\\w&.'-]*(?:\\s+[A-Z][\\w&.'-]*){0,3})"
const COMPANY_PATTERNS = [
  new RegExp(`${NAME}\\s+is\\s+hiring`),
  new RegExp(`(?:we(?:'|’)re|we are)\\s+hiring\\s+at\\s+${NAME}`, 'i'),
  new RegExp(`\\b(?:at|@)\\s+${NAME}`),
  new RegExp(`\\bjoin\\s+(?:us\\s+at\\s+|the\\s+team\\s+at\\s+|our\\s+team\\s+at\\s+)?${NAME}`),
  new RegExp(`company\\s*[:-]\\s*${NAME}`, 'i'),
]
const ROLE_PATTERNS = [
  /\b(?:role|position|opening|title)\s*[:-]\s*([^\n|•]{3,60})/i,
  /\bhiring\s+(?:for\s+)?(?:an?\s+|our\s+(?:first\s+)?)?((?:founding\s+|senior\s+|junior\s+|lead\s+)?[A-Za-z][\w/+ .-]{2,50}?(?:engineer|developer|intern|manager|analyst|designer|scientist|generalist|lead|associate|specialist|architect))\b/i,
  /\blooking\s+for\s+(?:an?\s+)?([A-Za-z][\w/+ .-]{2,50}?(?:engineer|developer|intern|manager|analyst|designer|scientist|generalist|associate|specialist))\b/i,
]
const STOP_NAMES = new Set(['we', 'i', 'our', 'the', 'my', 'this', 'hiring', 'dm', 'apply', 'linkedin', 'india', 'remote', 'bengaluru', 'bangalore', 'hyderabad', 'pune', 'mumbai', 'delhi', 'join', 'us', 'please', 'hey'])

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase()
  } catch {
    return null
  }
}

/** Words from a LinkedIn post address: /posts/name_hiring-backend-engineer-activity-123 */
function slugWords(url: string): string {
  const m = /linkedin\.com\/posts\/[^_/]+_([\w-]+?)-(?:activity|ugcpost|share)-/i.exec(url)
  return m ? m[1].replace(/-/g, ' ') : ''
}

export function parsePost(input: string): ParsedPost {
  const urls = input.match(URL_RE) ?? []
  const first = urls[0] ?? null
  const host = first ? hostOf(first) : null
  const source = host && /linkedin\.com|lnkd\.in/.test(host) ? 'linkedin' : host && /(^|\.)(x|twitter)\.com$/.test(host) ? 'x' : 'other'
  const text = [input, ...urls.map(slugWords)].join('\n')
  const boards: ParsedPost['boards'] = []
  const domains: string[] = []
  for (const u of urls) {
    const hit = board(u)
    if (hit) boards.push(hit)
    const h = hostOf(u)
    if (h && !hit && !SKIP_HOSTS.test(h)) domains.push(h.replace(/^(careers|jobs|apply)\./, ''))
  }
  const companies: string[] = []
  for (const re of COMPANY_PATTERNS) {
    for (const m of text.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))) {
      const name = m[1].replace(/[.,!]+$/, '').trim()
      if (name && !STOP_NAMES.has(name.toLowerCase()) && !companies.includes(name)) companies.push(name)
    }
  }
  for (const m of text.matchAll(/(?:^|\s)@([A-Za-z][\w]{1,30})/g)) if (!companies.includes(m[1])) companies.push(m[1])
  let role: string | null = null
  for (const re of ROLE_PATTERNS) {
    const m = re.exec(text)
    if (m) {
      role = m[1].replace(/\s+/g, ' ').trim()
      break
    }
  }
  if (!role) {
    const line = text.split('\n').find((l) => l.length < 80 && titleKeys(l).length > 0)
    role = line?.trim() ?? null
  }
  return { companies, domains: [...new Set(domains)], boards, role, source, url: first }
}

// ---------- looking the company up ----------

/** One row of data/companies_index.json: [domain, name, ats, slug]. */
export type IndexRow = [string, string, string, string]

export interface Lookup {
  companyId: string | null
  name: string | null
  ats: string | null
  inList: boolean // in our company list
  jobs: Job[] // its jobs in our feed (last 30 days) that fit the role, best first
  otherJobs: number // its other jobs in the feed
}

const words = (s: string) => new Set(norm(s).split(' ').filter((w) => w.length > 2))

function roleFits(title: string, role: string | null): number {
  if (!role) return 1
  const a = new Set(titleKeys(title))
  const shared = titleKeys(role).filter((k) => a.has(k)).length
  const w = words(role)
  const overlap = [...words(title)].filter((x) => w.has(x)).length
  return shared * 2 + overlap
}

export function lookupCompany(post: ParsedPost, index: IndexRow[], feed: Feed): Lookup {
  const companies = feed.companies
  const byDomain = new Map(index.map((r) => [r[0], r]))
  const byBoard = new Map(index.map((r) => [`${r[2]}:${r[3].toLowerCase()}`, r]))
  const byName = new Map(index.map((r) => [norm(r[1]), r]))
  let row: IndexRow | undefined
  for (const b of post.boards) row ??= byBoard.get(`${b.ats}:${b.slug}`)
  for (const d of post.domains) row ??= byDomain.get(d) ?? byDomain.get(d.split('.').slice(-2).join('.'))
  for (const n of post.companies) row ??= byName.get(norm(n))
  let id = row?.[0] ?? null
  if (!id) {
    // Companies with fresh jobs are in the feed even when the index is missing.
    const hit = Object.entries(companies).find(([, c]: [string, CompanyInfo]) => post.companies.some((n) => norm(n) === norm(c.name)))
    id = hit?.[0] ?? null
  }
  const name = row?.[1] ?? (id ? companies[id]?.name : null) ?? post.companies[0] ?? null
  const theirs = id ? feed.jobs.filter((j) => j.company_id === id) : []
  const ranked = theirs.map((j) => [roleFits(j.title, post.role), j] as const).sort((a, b) => b[0] - a[0])
  const fitting = ranked.filter(([s]) => s > 0).map(([, j]) => j)
  return { companyId: id, name, ats: row?.[2] ?? (id ? companies[id]?.ats : null) ?? null, inList: !!row || !!(id && companies[id]), jobs: fitting.slice(0, 5), otherJobs: theirs.length - fitting.length }
}

/** The public page of a job board. */
export function boardUrl(ats: string, slug: string): string | null {
  const urls: Record<string, string> = {
    greenhouse: `https://job-boards.greenhouse.io/${slug}`,
    lever: `https://jobs.lever.co/${slug}`,
    ashby: `https://jobs.ashbyhq.com/${slug}`,
    gem: `https://jobs.gem.com/${slug}`,
    keka: `https://${slug}.keka.com/careers`,
  }
  return urls[ats] ?? null
}

let indexPromise: Promise<IndexRow[]> | null = null

/** The full company list (written by the pipeline), loaded once on first use. */
export function loadCompanyIndex(feedUrl: string): Promise<IndexRow[]> {
  indexPromise ??= fetch(new URL('companies_index.json', new URL(feedUrl, window.location.href)))
    .then((r) => (r.ok ? (r.json() as Promise<IndexRow[]>) : []))
    .catch(() => [])
  return indexPromise
}

// ---------- saved posts ----------

export interface SavedPost {
  id: string
  savedAt: string
  source: ParsedPost['source']
  url: string | null
  text: string
  company: string | null
  companyId: string | null
  role: string | null
  jobIds: string[]
}

const KEY = 'jobscoop:posts'

export function usePosts() {
  const [posts, setPosts] = useState<SavedPost[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '[]') as SavedPost[]
    } catch {
      return []
    }
  })
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(posts)), [posts])
  const add = useCallback((p: SavedPost) => setPosts((all) => [p, ...all.filter((x) => x.id !== p.id)]), [])
  const remove = useCallback((id: string) => setPosts((all) => all.filter((x) => x.id !== id)), [])
  return { posts, add, remove }
}
