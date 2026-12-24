import type { Job } from '../types'
import type { Match } from './match'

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

const CITY: [RegExp, string][] = [
  [/bengaluru|bangalore/i, 'Bengaluru'],
  [/hyderabad/i, 'Hyderabad'],
  [/navi mumbai/i, 'Navi Mumbai'],
  [/mumbai|bombay/i, 'Mumbai'],
  [/\bpune\b/i, 'Pune'],
  [/gurugram|gurgaon/i, 'Gurugram'],
  [/noida/i, 'Noida'],
  [/\bdelhi\b/i, 'Delhi'],
  [/chennai/i, 'Chennai'],
  [/kolkata/i, 'Kolkata'],
  [/ahmedabad/i, 'Ahmedabad'],
]

/** "4th Floor, National Plaza, Ahmedabad- 380009, Gujarat, India" -> "Ahmedabad". */
export function shortPlace(location: string): string {
  const known = CITY.find(([re]) => re.test(location))
  if (known) return known[1]
  return location.split(/,|\s-\s/)[0].trim() || location
}

/** The cities, each once. Nothing for a remote job that only says "Remote": the badge says it. */
export function placeText(job: Job, max = 2): string {
  const all = [...new Set(job.locations.map(shortPlace))].filter((p) => !(job.remote === 'remote' && /^(remote|anywhere|india|global|worldwide)\b/i.test(p)))
  const more = all.length - max
  return all.slice(0, max).join(', ') + (more > 0 ? ` +${more}` : '')
}

const lakhs = (n: number) => String(Math.round(n / 1e4) / 10)

/** "INR 4,00,000.00 - 6,00,000.00" -> "₹4 to 6 lakh". Anything else stays as the post says it. */
function plainPay(text: string): string {
  const m = /^(?:INR|₹|Rs\.?)\s*([\d,]+)(?:\.0+)?\s*(?:-|–|to)\s*(?:INR|₹|Rs\.?)?\s*([\d,]+)(?:\.0+)?$/i.exec(text.trim())
  if (!m) return text
  const [low, high] = [m[1], m[2]].map((x) => Number(x.replace(/,/g, '')))
  if (low >= 1e5 && high >= 1e5) return low === high ? `₹${lakhs(low)} lakh` : `₹${lakhs(low)} to ${lakhs(high)} lakh`
  const n = (x: number) => `₹${x.toLocaleString('en-IN')}`
  return low === high ? n(low) : `${n(low)} to ${n(high)}`
}

export function salaryText(job: Job): string | null {
  const s = job.salary
  if (!s) return null
  if (s.text) return plainPay(s.text)
  if (s.min && s.max) {
    const per = s.interval ? ` / ${s.interval}` : ''
    if (s.currency === 'INR') return plainPay(`INR ${s.min} - ${s.max}`) + per
    const fmt = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))
    return `${s.currency ?? ''} ${fmt(s.min)} - ${fmt(s.max)}${per}`.trim()
  }
  return null
}

/** The matcher's reasons in plain words, without what the row already shows (role, place, age). */
export function whyWords(m: Match): { good: string[]; also: string | null } {
  const good = m.reasons.filter((r) => !/ role$|^in |^posted |^remote/.test(r)).map((r) => r.replace(/^matches /, 'Your skills: '))
  const gap = m.gaps[0]?.replace(/^gap: /, 'Also asks for: ') ?? null
  return { good, also: gap && gap[0].toUpperCase() + gap.slice(1) }
}
