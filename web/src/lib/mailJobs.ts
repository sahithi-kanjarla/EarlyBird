// Jobs from the user's own job alert emails, read by their Gmail script (gmail/JobScoop.gs).
// Kept only in this browser. Nothing here visits the linked sites: links open in a new tab.
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { CompanyInfo, Feed, Job } from '../types'
import { hardFilter, roleFit, titleKeys } from './match'
import type { IndexRow } from './posts'
import type { Profile } from './profile'
import { norm } from './rules'
import { nameKey as legalKey } from './startups'

export interface MailJob {
  id: string
  title: string
  company: string
  place: string
  link: string
  direct?: boolean // false: the link opens the email, not the job
  site: string
  at: string
}

interface Stored {
  jobs: MailJob[]
  dismissed: string[]
}

const KEY = 'jobscoop:mailjobs'
const EVENT = 'jobscoop:mailjobs'
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')

/** Only well-formed rows, and only https links, whatever the script answered. */
export function cleanJobs(rows: unknown): MailJob[] {
  if (!Array.isArray(rows)) return []
  return rows
    .map((r) => (r && typeof r === 'object' ? (r as Record<string, unknown>) : {}))
    .map((r) => ({
      id: text(r.id, 120),
      title: text(r.title, 110),
      company: text(r.company, 80),
      place: text(r.place, 80),
      link: text(r.link, 500),
      direct: r.direct !== false,
      site: text(r.site, 30),
      at: text(r.at, 30),
    }))
    .filter((j) => j.id && j.title && j.company && /^https:\/\//.test(j.link) && !Number.isNaN(Date.parse(j.at)))
}

function read(): Stored {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return { jobs: cleanJobs(d?.jobs), dismissed: Array.isArray(d?.dismissed) ? d.dismissed : [] }
  } catch {
    return { jobs: [], dismissed: [] }
  }
}

function write(s: Stored) {
  localStorage.setItem(KEY, JSON.stringify(s))
  window.dispatchEvent(new Event(EVENT))
}

/** Keep what the script sent (it holds the last 14 days itself). */
export function saveMailJobs(rows: unknown) {
  const old = read()
  const jobs = cleanJobs(rows)
  const ids = new Set(jobs.map((j) => j.id))
  write({ jobs, dismissed: old.dismissed.filter((id) => ids.has(id)) })
}

export interface MailJobs {
  jobs: MailJob[]
  dismissed: Set<string>
  dismiss: (id: string) => void
  restore: () => void
}

export function useMailJobs(): MailJobs {
  const [s, setS] = useState<Stored>(read)
  useEffect(() => {
    const on = () => setS(read())
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])
  const dismiss = useCallback((id: string) => {
    const now = read()
    write({ ...now, dismissed: [...new Set([...now.dismissed, id])] })
  }, [])
  const restore = useCallback(() => write({ ...read(), dismissed: [] }), [])
  return useMemo(() => ({ jobs: s.jobs, dismissed: new Set(s.dismissed), dismiss, restore }), [s, dismiss, restore])
}

// ---------- the same job on a careers page ----------

const LEVEL = /\b(senior|sr|junior|jr|lead|staff|principal|intern|internship|trainee|i{1,3}|iv|[1-5])\b/g
const levels = (t: string) => (norm(t).match(LEVEL) ?? []).sort().join(' ').replace(/\bsr\b/g, 'senior').replace(/\bjr\b/g, 'junior')
const words = (t: string) => new Set(norm(t).replace(/[^a-z0-9+# ]/g, ' ').split(' ').filter((w) => w.length > 1 && !/^(and|the|for|with|in|at|of|remote|hybrid|india|yrs|years|exp|experience)$/.test(w)))

/** Two titles for one opening: the same level and mostly the same words. */
export function sameTitle(a: string, b: string): boolean {
  if (norm(a) === norm(b)) return true
  if (levels(a) !== levels(b)) return false
  const x = words(a)
  const y = words(b)
  const shared = [...x].filter((w) => y.has(w)).length
  return shared > 0 && shared / Math.max(x.size, y.size) >= 0.6
}

/** Legal endings and spaces aside. "Acme Labs" and "Acme Software" stay two companies. */
const nameKey = (s: string) => legalKey(s).replace(/ /g, '')

export interface CompanyBook {
  /** The company's id when its careers page is one we check. Names must match exactly (legal endings aside). */
  find: (name: string) => string | null
}

export function companyBook(index: IndexRow[], companies: Record<string, CompanyInfo>): CompanyBook {
  const byName = new Map<string, string | null>() // null: two companies share the name
  const add = (name: string, id: string) => {
    const key = nameKey(name)
    byName.set(key, byName.has(key) && byName.get(key) !== id ? null : id)
  }
  for (const [id, name] of index) add(name, id)
  for (const [id, c] of Object.entries(companies)) add(c.name, id)
  return { find: (name) => (nameKey(name) ? (byName.get(nameKey(name)) ?? null) : null) }
}

export type MailJobView =
  | { kind: 'verified'; mail: MailJob; job: Job } // the same job, from the company's careers page
  | { kind: 'tracked'; mail: MailJob; companyId: string } // we check the company, but don't see this job
  | { kind: 'new'; mail: MailJob } // a company we don't know

/** Alert jobs for the page: duplicates (same company and title, any site) shown once, the
 *  careers-page version preferred, newest first. */
export function viewMailJobs(mail: MailJob[], feed: Feed, book: CompanyBook): MailJobView[] {
  const byCompany = new Map<string, Job[]>()
  for (const j of feed.jobs) byCompany.set(j.company_id, [...(byCompany.get(j.company_id) ?? []), j])
  const out: MailJobView[] = []
  const seen = new Set<string>()
  for (const m of [...mail].sort((a, b) => b.at.localeCompare(a.at))) {
    const id = book.find(m.company)
    const job = id ? byCompany.get(id)?.find((j) => sameTitle(j.title, m.title)) : undefined
    const key = job ? job.id : `${nameKey(m.company)}|${norm(m.title)}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(job ? { kind: 'verified', mail: m, job } : id ? { kind: 'tracked', mail: m, companyId: id } : { kind: 'new', mail: m })
  }
  return out
}

/** An alert's facts as a job, so the profile's rules can judge it (role, level, place). */
export function asJob(m: MailJob): Job {
  return {
    id: `alert:${m.id}`,
    company_id: '',
    title: m.title,
    type: /\bintern(ship)?\b/i.test(m.title) ? 'internship' : 'unknown',
    level: /\b(senior|sr|snr|staff|principal|lead)\b/i.test(m.title) ? 'senior' : undefined,
    locations: m.place ? [m.place] : [],
    remote: /\bremote\b|work from home/i.test(m.place) ? 'remote' : 'unknown',
    remote_scope: /india/i.test(m.place) ? 'india' : 'unknown',
    apply_url: m.link,
    first_seen_at: m.at,
    last_seen_at: m.at,
    is_repost: false,
    baseline: false,
    verified: false,
    source: m.site,
    shard: -1,
  }
}

/** Why the profile rules this one out, or null. */
export function ruledOut(m: MailJob, p: Profile | null): string | null {
  return p ? hardFilter(asJob(m), undefined, p)[0] : null
}

/** A role from the user's list first, then newest. */
export function mailRank(m: MailJob, p: Profile | null): number {
  if (!p) return 0
  const [tier] = roleFit(m.title, p)
  return tier === 'primary' ? 2 : tier ? 1 : titleKeys(m.title).length ? 0.5 : 0
}
