// LinkedIn and X helpers. No scraping and no requests to LinkedIn or X from our code:
// search links open in the user's own logged-in browser, and pasted posts are read here.
import { useCallback, useEffect, useState } from 'react'
import type { CompanyInfo, Feed, Job } from '../types'
import { titleKeys } from './match'
import type { Profile } from './profile'
import { norm } from './rules'

export interface SearchLink {
  site: 'linkedin' | 'x'
  label: string
  url: string
}

const LINKEDIN = 'https://www.linkedin.com/search/results/content/'
const X_SEARCH = 'https://x.com/search'

/** LinkedIn post search, newest first, last 24 hours (the same address LinkedIn's own filters build). */
export function linkedinUrl(query: string): string {
  const p = new URLSearchParams({ keywords: query, sortBy: '"date_posted"', datePosted: '"past-24h"' })
  return `${LINKEDIN}?${p}`
}

export function xUrl(query: string): string {
  return `${X_SEARCH}?${new URLSearchParams({ q: query, f: 'live' })}`
}

const quote = (s: string) => `"${s.replace(/"/g, '')}"`

/** Places to search in: preferred cities, plus "India" and "remote" when they apply. */
function places(p: Profile): string[] {
  const out = p.locations.preferred.filter((x) => norm(x) !== 'remote').slice(0, 3)
  if (p.remote.accept.length || p.locations.preferred.some((x) => norm(x) === 'remote')) out.push('remote')
  return out.length ? out : ['India']
}

/** How the person hiring words it; "X is hiring" is mostly people passing jobs on. */
const FIRST_PERSON = `(${quote("we're hiring")} OR ${quote("I'm hiring")})`

/** One-click searches built from the profile's roles and places. */
export function searchLinks(p: Profile | null): SearchLink[] {
  const roles = p ? [...p.roles.primary, ...p.roles.also_fine].slice(0, 4) : ['Software Engineer']
  const where = p ? places(p) : ['India']
  const near = `(${where.join(' OR ')})`
  const links: SearchLink[] = []
  for (const role of roles) {
    const q = `${FIRST_PERSON} ${quote(role)} ${near}`
    links.push({ site: 'linkedin', label: role, url: linkedinUrl(q) })
  }
  const extra = [
    { label: 'Founding engineer', q: `${FIRST_PERSON} ${quote('founding engineer')} ${near}` },
    { label: 'Interns and freshers', q: `${FIRST_PERSON} (intern OR fresher) ${near}` },
  ]
  for (const e of extra) links.push({ site: 'linkedin', label: e.label, url: linkedinUrl(e.q) })
  const roleOr = roles
    .slice(0, 3)
    .map(quote)
    .join(' OR ')
  links.push({ site: 'x', label: 'Hiring posts on X', url: xUrl(`(hiring OR ${quote("we're hiring")}) (${roleOr}) (${where.join(' OR ')}) -filter:replies`) })
  links.push({ site: 'x', label: 'Founding engineer on X', url: xUrl(`${quote('founding engineer')} hiring (${where.join(' OR ')}) -filter:replies`) })
  return links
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
