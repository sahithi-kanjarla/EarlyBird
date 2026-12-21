import type { CompanyInfo, Job } from '../types'
import { inIndia } from './filter'
import { hoursAgo, isFresh } from './fresh'

const DAY = 24

/** New jobs per day for the last `days` days, oldest first. Day 0 is the last 24 hours. */
export function perDay(jobs: Job[], now: Date, days = 7): { label: string; count: number }[] {
  const out = Array.from({ length: days }, (_, i) => {
    const d = new Date(now.getTime() - (days - 1 - i) * DAY * 3_600_000)
    const label = i === days - 1 ? 'Today' : d.toLocaleDateString('en', { weekday: 'short' })
    return { label, count: 0 }
  })
  for (const j of jobs) {
    if (!isFresh(j, days * DAY, now)) continue
    const h = hoursAgo(j, now)
    if (h === null) continue
    const idx = days - 1 - Math.floor(h / DAY)
    if (idx >= 0) out[idx].count += 1
  }
  return out
}

export function countBy<T extends string>(jobs: Job[], key: (j: Job) => T): Record<T, number> {
  const out = {} as Record<T, number>
  for (const j of jobs) out[key(j)] = (out[key(j)] ?? 0) + 1
  return out
}

/** Companies with the most fresh jobs, largest first. */
export function topCompanies(
  jobs: Job[],
  companies: Record<string, CompanyInfo>,
  limit = 5,
): { id: string; name: string; count: number }[] {
  const counts = countBy(jobs, (j) => j.company_id)
  return Object.entries(counts)
    .map(([id, count]) => ({ id, name: companies[id]?.name ?? id, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit)
}

export function summary(jobs: Job[], now: Date) {
  const fresh = (h: number) => jobs.filter((j) => isFresh(j, h, now))
  const in48 = fresh(48)
  return {
    in3h: fresh(3).length,
    in24h: fresh(24).length,
    in48h: in48.length,
    india48: in48.filter(inIndia).length,
    remote48: in48.filter((j) => j.remote === 'remote').length,
  }
}
