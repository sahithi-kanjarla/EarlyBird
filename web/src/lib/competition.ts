// A rough competition estimate per job, only from things we can observe.
// Never an applicant count: we do not have one.
import type { CompanyInfo, Job } from '../types'
import { hoursAgo } from './fresh'

export type Level = 'low' | 'medium' | 'high'

export interface Competition {
  level: Level
  points: number
  reasons: string[]
}

export const LEVEL_LABEL: Record<Level, string> = { low: 'Low competition', medium: 'Medium competition', high: 'High competition' }

function agePoints(h: number | null, reasons: string[]): number {
  if (h === null) {
    reasons.push('posting date unknown')
    return 1
  }
  if (h < 6) {
    reasons.push(`posted ${Math.max(1, Math.floor(h))}h ago, few have seen it`)
    return -1
  }
  if (h < 24) return 0
  if (h < 72) {
    reasons.push('posted 1-3 days ago')
    return 1
  }
  reasons.push('posted over 3 days ago')
  return 2
}

function companyPoints(c: CompanyInfo | undefined, reasons: string[]): number {
  if (!c) return 0
  let p = 0
  if (c.famous) {
    reasons.push('well-known company, draws many applicants')
    p += 3
  }
  const roles = c.open_roles ?? 0
  if (roles >= 100) {
    reasons.push(`${roles} open roles: a big, visible employer`)
    p += 1
  } else if (roles > 0 && roles <= 5 && !c.famous) {
    reasons.push(`small team hiring (${roles} open ${roles === 1 ? 'role' : 'roles'})`)
    p -= 1
  }
  if (c.team_size && c.team_size <= 50) {
    reasons.push(`team of about ${c.team_size}`)
    p -= 1
  } else if (c.team_size && c.team_size >= 1000) {
    reasons.push(`team of ${c.team_size}+`)
    p += 1
  }
  if (c.yc && roles >= 20) {
    reasons.push('YC company with many openings, widely seen')
    p += 1
  }
  return p
}

function placePoints(job: Job, reasons: string[]): number {
  if (job.remote === 'remote') {
    if (job.remote_scope === 'global') {
      reasons.push('remote worldwide: open to applicants everywhere')
      return 2
    }
    if (job.remote_scope === 'us_only') {
      reasons.push('US-wide remote pool')
      return 1
    }
    if (job.remote_scope === 'india') {
      reasons.push('remote across India')
      return 1
    }
    return 1
  }
  if (job.remote === 'onsite' || job.remote === 'hybrid') {
    reasons.push('office-based: only people nearby apply')
    return -1
  }
  return 0
}

export function competition(job: Job, company: CompanyInfo | undefined, now: Date): Competition {
  const reasons: string[] = []
  let points = agePoints(hoursAgo(job, now), reasons) + companyPoints(company, reasons) + placePoints(job, reasons)
  if ((job.type === 'internship' || job.type === 'new_grad') && (company?.famous || (company?.open_roles ?? 0) >= 100)) {
    reasons.push('entry roles at big names get many applications')
    points += 1
  }
  const level: Level = points <= 0 ? 'low' : points <= 2 ? 'medium' : 'high'
  return { level, points, reasons }
}
