import type { Job } from '../types'

export const TYPE_LABEL: Record<Job['type'], string | null> = {
  full_time: 'Full-time',
  internship: 'Internship',
  new_grad: 'New grad',
  contract: 'Contract',
  unknown: null,
}

const REMOTE_LABEL: Record<Job['remote'], string | null> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'On-site',
  unknown: null,
}

const SCOPE_LABEL: Record<Job['remote_scope'], string | null> = {
  global: 'worldwide',
  india: 'India',
  us_only: 'US only',
  unknown: null,
}

export function workMode(job: Job): string | null {
  const mode = REMOTE_LABEL[job.remote]
  const scope = SCOPE_LABEL[job.remote_scope]
  return mode && scope && job.remote === 'remote' ? `${mode}, ${scope}` : mode
}

export function placeText(job: Job, max = 2): string {
  const shown = job.locations.slice(0, max).map((l) => l.replace(/, India$/, ''))
  const more = job.locations.length - max
  return shown.join(' · ') + (more > 0 ? ` +${more}` : '')
}

export function salaryText(job: Job): string | null {
  const s = job.salary
  if (!s) return null
  if (s.text) return s.text
  if (s.min && s.max) {
    const fmt = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))
    const per = s.interval ? ` / ${s.interval}` : ''
    return `${s.currency ?? ''} ${fmt(s.min)} - ${fmt(s.max)}${per}`.trim()
  }
  return null
}
