// Everything the web app and the Apply Helper may say to each other. Both sides check every
// message with these functions: exact fields, right types, sensible sizes. Anything else is refused.
import { isPageOf, jobKey, keyFromUrl, systemOf } from './job.ts'

export const VERSION = 1

export interface FileCopy {
  name: string
  type: string
  base64: string
}
export interface Answered {
  question: string
  answer: string
}
export type Country = 'India' | ''
/** One job's resume, made in the web app, for that job's form only. */
export interface JobPack {
  id: string
  title: string
  company: string
  applyUrl: string
  /** The one country the job is in, when JobScoop is sure; '' when not. */
  country: Country
  description: string
  resume: FileCopy
  /** Only a letter the user chose to send. */
  letter: { text: string; file: FileCopy } | null
  madeAt: string
}
/** What was sent for one job, kept with the Tracker entry. Plain JSON, so it is easy to sync. */
export interface AppRecord {
  id: string
  title: string
  company: string
  applyUrl: string
  description: string
  resume: FileCopy | null
  letter: string
  answers: Answered[]
  tailored: boolean
  appliedAt: string
}
export interface OpenQuestions {
  id: string
  title: string
  company: string
  questions: string[]
}

/** Jobs the user ticked, for the helper's own window to go through. Sending this starts nothing. */
export interface Group {
  jobs: { id: string; score: number }[]
  /** Companies where the user is at interview stage. */
  paused: string[]
}
export const MAX_GROUP = 10

/** What the web app knows about the user that a form may ask. The helper puts it in its empty boxes. */
export const PROFILE_KEYS = ['firstName', 'lastName', 'email', 'phone', 'city', 'linkedin', 'github', 'portfolio', 'college', 'degree', 'fieldOfStudy', 'eduStart', 'eduEnd', 'gradYear', 'cgpa', 'skills'] as const
export type ProfileDetails = Partial<Record<(typeof PROFILE_KEYS)[number], string>>

export type Request =
  | { v: 1; type: 'hello' }
  | { v: 1; type: 'job'; job: JobPack }
  | { v: 1; type: 'records' }
  | { v: 1; type: 'gotRecords'; keep: string[] }
  | { v: 1; type: 'questions'; id: string }
  | { v: 1; type: 'answers'; id: string; answers: Answered[] }
  | { v: 1; type: 'group'; group: Group }
  | { v: 1; type: 'drafts'; id: string; answers: Answered[] }
  | { v: 1; type: 'profile'; details: ProfileDetails }
export interface Refused { ok: false; error: string }
export interface Replies {
  hello: { ok: true; version: string; ready: boolean }
  job: { ok: true }
  records: { ok: true; records: AppRecord[] }
  gotRecords: { ok: true }
  questions: { ok: true; open: OpenQuestions | null }
  answers: { ok: true }
  group: { ok: true }
  drafts: { ok: true }
  profile: { ok: true }
}
export type Reply = Refused | Replies[Request['type']]

class Bad extends Error {}
type Obj = Record<string, unknown>

/** An object with exactly these keys. */
function shape(v: unknown, keys: string[], what: string): Obj {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Bad(`${what} is not an object`)
  const got = Object.keys(v)
  if (got.length !== keys.length || got.some((k) => !keys.includes(k))) throw new Bad(`${what} has the wrong fields`)
  return v as Obj
}
/** Text without control characters, except line breaks and tabs. */
function text(v: unknown, max: number, what: string, min = 0): string {
  // oxlint-disable-next-line no-control-regex
  if (typeof v !== 'string' || v.length > max || v.trim().length < min || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v)) throw new Bad(`${what} is not valid text`)
  return v
}
function list<T>(v: unknown, max: number, what: string, each: (x: unknown) => T): T[] {
  if (!Array.isArray(v) || v.length > max) throw new Bad(`${what} is not a valid list`)
  return v.map(each)
}
function yes(v: unknown, what: string): boolean {
  if (typeof v !== 'boolean') throw new Bad(`${what} is not yes or no`)
  return v
}
function date(v: unknown, what: string): string {
  const s = text(v, 40, what, 10)
  if (!/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(s) || Number.isNaN(Date.parse(s))) throw new Bad(`${what} is not a date`)
  return s
}
export const JOB_ID = /^[a-z0-9_-]{2,20}:[\w.\- ]{1,120}:[\w.\-/]{1,120}$/i
function anyId(v: unknown): string {
  const s = text(v, 260, 'job id', 5)
  if (!JOB_ID.test(s)) throw new Bad('job id is not valid')
  return s
}
/** The id of a job on a hiring system the helper can fill. */
function formId(v: unknown): string {
  const s = anyId(v)
  if (!systemOf(s)) throw new Bad('this hiring system is not supported')
  return s
}
export function webAddress(v: unknown, what = 'link'): string {
  const s = text(v, 2000, what, 8)
  let u: URL
  try {
    u = new URL(s)
  } catch {
    throw new Bad(`${what} is not a web address`)
  }
  if (u.protocol !== 'https:' || u.username || u.password) throw new Bad(`${what} is not a safe web address`)
  return s
}
const MAX_FILE = 7_000_000 // base64 of about 5 MB
const TYPES = /^application\/(pdf|msword|vnd\.openxmlformats-officedocument\.wordprocessingml\.document)$/
export function checkFile(v: unknown, pdfOnly = false): FileCopy {
  const f = shape(v, ['name', 'type', 'base64'], 'file')
  const name = text(f.name, 200, 'file name', 5)
  const type = text(f.type, 100, 'file type')
  const base64 = text(f.base64, pdfOnly ? 2_000_000 : MAX_FILE, 'file')
  if (/[\\/:*?"<>|\n\r\t]/.test(name) || !/\.(pdf|docx?)$/i.test(name)) throw new Bad('file name is not valid')
  if (!TYPES.test(type) || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4) throw new Bad('file is not valid')
  if (pdfOnly && (type !== 'application/pdf' || !/\.pdf$/i.test(name) || !base64.startsWith('JVBERi0'))) throw new Bad('file is not a PDF')
  return { name, type, base64 }
}
const answered = (v: unknown): Answered => {
  const a = shape(v, ['question', 'answer'], 'answer')
  return { question: text(a.question, 2000, 'question', 1), answer: text(a.answer, 10_000, 'answer') }
}

export function checkPack(v: unknown): JobPack {
  const p = shape(v, ['id', 'title', 'company', 'applyUrl', 'country', 'description', 'resume', 'letter', 'madeAt'], 'job')
  const id = formId(p.id)
  const applyUrl = webAddress(p.applyUrl)
  // On a hiring system's own site the link must be about this same job.
  const key = keyFromUrl(applyUrl)
  if (key ? key !== jobKey(id) : !isPageOf(applyUrl, { id, applyUrl })) throw new Bad('the link is not for this job')
  let letter: JobPack['letter'] = null
  if (p.letter !== null) {
    const l = shape(p.letter, ['text', 'file'], 'cover letter')
    letter = { text: text(l.text, 10_000, 'cover letter', 1), file: checkFile(l.file, true) }
  }
  if (p.country !== 'India' && p.country !== '') throw new Bad('country is not valid')
  return {
    id, applyUrl, letter, country: p.country,
    title: text(p.title, 300, 'title', 1),
    company: text(p.company, 200, 'company', 1),
    description: text(p.description, 60_000, 'description'),
    resume: checkFile(p.resume, true),
    madeAt: date(p.madeAt, 'date'),
  }
}

export function checkRecord(v: unknown): AppRecord {
  const r = shape(v, ['id', 'title', 'company', 'applyUrl', 'description', 'resume', 'letter', 'answers', 'tailored', 'appliedAt'], 'record')
  return {
    id: anyId(r.id),
    title: text(r.title, 300, 'title', 1),
    company: text(r.company, 200, 'company', 1),
    applyUrl: webAddress(r.applyUrl),
    description: text(r.description, 60_000, 'description'),
    resume: r.resume === null ? null : checkFile(r.resume),
    letter: text(r.letter, 10_000, 'cover letter'),
    answers: list(r.answers, 200, 'answers', answered),
    tailored: yes(r.tailored, 'tailored'),
    appliedAt: date(r.appliedAt, 'date'),
  }
}

function checkOpen(v: unknown): OpenQuestions {
  const o = shape(v, ['id', 'title', 'company', 'questions'], 'questions')
  return {
    id: formId(o.id),
    title: text(o.title, 300, 'title'),
    company: text(o.company, 200, 'company'),
    questions: list(o.questions, 40, 'questions', (q) => text(q, 2000, 'question', 1)),
  }
}

function checkGroup(v: unknown): Group {
  const g = shape(v, ['jobs', 'paused'], 'group')
  const jobs = list(g.jobs, MAX_GROUP, 'jobs', (x) => {
    const j = shape(x, ['id', 'score'], 'job')
    if (typeof j.score !== 'number' || !(j.score >= 0 && j.score <= 100)) throw new Bad('score is not valid')
    return { id: formId(j.id), score: j.score }
  })
  if (!jobs.length || new Set(jobs.map((j) => jobKey(j.id))).size !== jobs.length) throw new Bad('jobs are empty or repeated')
  return { jobs, paused: list(g.paused, 500, 'companies', (c) => text(c, 200, 'company', 1)) }
}

function checkProfile(v: unknown): ProfileDetails {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Bad('details are not an object')
  const out: ProfileDetails = {}
  for (const [k, x] of Object.entries(v)) {
    const key = PROFILE_KEYS.find((p) => p === k)
    if (!key) throw new Bad('details have an unknown field')
    out[key] = text(x, key === 'skills' ? 4000 : 500, 'detail', 1)
  }
  return out
}

/** Checks a message from the web app. Throws when anything about it is not as expected. */
export function checkRequest(v: unknown): Request {
  const type = (v as Obj | null)?.type
  const only = (...keys: string[]): Obj => {
    const o = shape(v, ['v', 'type', ...keys], 'message')
    if (o.v !== VERSION) throw new Bad('update the Apply Helper')
    return o
  }
  switch (type) {
    case 'hello':
    case 'records':
      only()
      return { v: 1, type }
    case 'job':
      return { v: 1, type, job: checkPack(only('job').job) }
    case 'gotRecords':
      return { v: 1, type, keep: list(only('keep').keep, 100, 'records', (x) => text(x, 320, 'record', 5)) }
    case 'questions':
      return { v: 1, type, id: formId(only('id').id) }
    case 'answers':
    case 'drafts': {
      const o = only('id', 'answers')
      return { v: 1, type, id: formId(o.id), answers: list(o.answers, 40, 'answers', answered) }
    }
    case 'group':
      return { v: 1, type, group: checkGroup(only('group').group) }
    case 'profile':
      return { v: 1, type, details: checkProfile(only('details').details) }
    default:
      throw new Bad('unknown message')
  }
}

const REPLIES: { [T in Request['type']]: (v: unknown) => Replies[T] } = {
  hello: (v) => {
    const r = shape(v, ['ok', 'version', 'ready'], 'reply')
    return { ok: true, version: text(r.version, 20, 'version', 1), ready: yes(r.ready, 'ready') }
  },
  records: (v) => ({ ok: true, records: list(shape(v, ['ok', 'records'], 'reply').records, 100, 'records', checkRecord) }),
  questions: (v) => {
    const open = shape(v, ['ok', 'open'], 'reply').open
    return { ok: true, open: open === null ? null : checkOpen(open) }
  },
  job: done,
  gotRecords: done,
  answers: done,
  group: done,
  drafts: done,
  profile: done,
}
function done(v: unknown): { ok: true } {
  shape(v, ['ok'], 'reply')
  return { ok: true }
}

/** Checks the helper's reply to one kind of message. Throws when it is not as expected. */
export function checkReply<T extends Request['type']>(type: T, v: unknown): Replies[T] | Refused {
  const o = v as Obj | null
  if (o?.ok === false) return { ok: false, error: text(shape(v, ['ok', 'error'], 'reply').error, 300, 'error') }
  if (o?.ok !== true) throw new Bad('no valid reply')
  return REPLIES[type](v)
}

/** One application, for saying "I have this record now". */
export const recordKey = (r: Pick<AppRecord, 'id' | 'appliedAt'>): string => `${jobKey(r.id)}@${r.appliedAt}`

/** True for the web app's own address: its origin and its folder, never the rest of the site. */
export function isSite(url: string | undefined, site: string): boolean {
  try {
    const u = new URL(url ?? '')
    const s = new URL(site)
    return u.origin === s.origin && u.pathname.startsWith(s.pathname)
  } catch {
    return false
  }
}
