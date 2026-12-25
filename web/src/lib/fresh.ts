// Freshness rules, matching pipeline/freshness.py (PRD 6.1).
import type { Job } from '../types'

const HOUR = 3_600_000
/** The feed is checked about every hour; after this many hours the pages say it is old. */
export const STALE_HOURS = 6

/** The time behind "posted Xh ago": the ATS date, else when we first saw it.
 *  Jobs from a board's first fetch (baseline) only trust the ATS date. */
export function shownTime(job: Job): Date | null {
  if (job.posted_at) return new Date(job.posted_at)
  return job.baseline ? null : new Date(job.first_seen_at)
}

export function isFresh(job: Job, hours: number, now: Date): boolean {
  if (job.is_repost) return false
  const since = now.getTime() - hours * HOUR
  const posted = job.posted_at ? new Date(job.posted_at).getTime() : null
  if (job.baseline) return posted !== null && posted >= since
  return new Date(job.first_seen_at).getTime() >= since && (posted === null || posted >= since)
}

export function hoursAgo(job: Job, now: Date): number | null {
  const t = shownTime(job)
  return t ? Math.max(0, (now.getTime() - t.getTime()) / HOUR) : null
}

export function ageLabel(job: Job, now: Date): string {
  const h = hoursAgo(job, now)
  if (h === null) return 'Date unknown'
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m ago`
  if (h < 48) return `${Math.floor(h)}h ago`
  return `${Math.floor(h / 24)}d ago`
}

export function sinceLabel(iso: string, now: Date): string {
  const minutes = Math.round((now.getTime() - new Date(iso).getTime()) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)} days ago`
}
