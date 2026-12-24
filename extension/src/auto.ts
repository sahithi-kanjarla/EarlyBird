import { jobKey, NEEDS_PERSON, systemOf } from '../../shared/job.ts'
import type { Group, JobPack } from '../../shared/messages.ts'
import { questionKey } from './scan.ts'
import type { AutoSettings, Row } from './types.ts'

/** The rules of auto apply, with no browser in them. Each gives a reason to stop, in plain
 *  words, or nothing. When in doubt a rule stops: the job then goes to "Needs you". */
export const AUTO_OFF: AutoSettings = { on: false, perDay: 10, perCompany: 2, minScore: 60 }
export const LIMITS = { perDay: [1, 10], perCompany: [1, 3], minScore: [0, 100] } as const
export const COMPANY_DAYS = 30

/** Every application we know was sent, or may have been. An entry is never sent again. */
export interface Applied {
  id: string
  title: string
  company: string
  at: string
  how: 'you' | 'auto'
  /** 'sending' is written before the button is pressed, so a crash can never lead to a second try. */
  state: 'sending' | 'sent' | 'unclear' | 'rejected'
}

export interface JobFacts {
  settings: AutoSettings
  group: Group
  id: string
  pack: JobPack | null
  applied: Applied[]
  now: Date
}

const sameDay = (iso: string, now: Date): boolean => new Date(iso).toDateString() === now.toDateString()
const same = (a: string, b: string): boolean => questionKey(a) === questionKey(b)

/** Asked before a form is opened, and once more right before Submit. */
export function whyNotThisJob(f: JobFacts): string | null {
  const { settings: s, pack, applied, now } = f
  const job = f.group.jobs.find((j) => jobKey(j.id) === jobKey(f.id))
  if (!s.on) return 'Auto apply is off'
  if (!job) return 'You did not tick this job'
  if (!pack || jobKey(pack.id) !== jobKey(f.id)) return 'There is no resume for this job. Make one in JobScoop'
  const before = applied.find((a) => jobKey(a.id) === jobKey(f.id))
  if (before) {
    return before.state === 'sent' ? 'You already applied to this job'
      : before.state === 'rejected' ? 'The site did not accept it last time. Please finish it yourself'
        : 'It may already have been sent. Check your email before you try again'
  }
  if (applied.some((a) => same(a.company, pack.company) && same(a.title, pack.title))) return `You already applied for this role at ${pack.company}`
  if (f.group.paused.some((c) => same(c, pack.company))) return `You are at interview stage with ${pack.company}`
  if (job.score < s.minScore) return `It matches you ${Math.round(job.score)} of 100. Your minimum is ${s.minScore}`
  if (applied.filter((a) => a.how === 'auto' && sameDay(a.at, now)).length >= Math.min(s.perDay, LIMITS.perDay[1])) return `Today's limit of ${s.perDay} is reached`
  const recent = applied.filter((a) => same(a.company, pack.company) && now.getTime() - Date.parse(a.at) < COMPANY_DAYS * 86_400_000)
  if (recent.length >= s.perCompany) return `You already sent ${recent.length} to ${pack.company} in ${COMPANY_DAYS} days`
  return null
}

/** What the page looks like right before Submit (see submit.ts). */
export interface PageFacts {
  rightJob: boolean
  captcha: boolean
  secret: boolean
  valid: boolean
  /** Visible buttons that say "Submit application" or the like. */
  buttons: number
}

/** Reasons not to submit this filled form. Empty = every rule holds. */
export function whyNotThisForm(rows: Row[], page: PageFacts, pack: JobPack): string[] {
  const why: string[] = []
  const name = (r: Row): string => `“${r.label.length > 90 ? `${r.label.slice(0, 90)}…` : r.label}”`
  if (NEEDS_PERSON.includes(systemOf(pack.id)!)) why.push('On this site only you can press Submit')
  if (!page.rightJob) why.push('The page is not about this job')
  if (page.captcha) why.push('It asks you to prove you are a person')
  if (page.secret) why.push('It asks for a password or a code')
  if (!rows.some((r) => r.kind === 'file' && r.status === 'filled' && r.value.includes(pack.resume.name))) why.push('The resume for this job is not on the form')
  for (const r of rows) {
    if (r.status === 'yours' && r.required) why.push(`Only you can answer ${name(r)}`)
    else if (r.status === 'yours' && r.value) why.push(`A personal question already has an answer: ${name(r)}`)
    else if (r.status === 'check') why.push(`Please check ${name(r)}`)
    else if (r.status === 'kept') why.push(`This was filled before the helper came: ${name(r)}`)
    else if (r.status === 'needs' || (r.required && !r.value)) why.push(`Needs your answer: ${name(r)}`)
  }
  if (!why.length && !page.valid) why.push('The form says something is missing')
  if (!why.length && page.buttons !== 1) why.push(page.buttons ? 'There is more than one Submit button' : 'There is no Submit button here. The form may have more pages')
  return why
}
