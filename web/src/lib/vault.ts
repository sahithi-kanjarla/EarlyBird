// What was sent for each job: the resume file, letter, answers and full description. Kept in this
// browser's IndexedDB (files are too big for localStorage), next to the Tracker entry of the same
// id. Each entry is plain JSON with a date, so it can be exported now and synced later.
import { checkRecord, type AppRecord } from '../../../shared/messages'
import { readPosting } from './postings'
import type { JobSnapshot } from './tracker'

export interface Saved extends AppRecord {
  /** 'made': a resume was made, nothing more. 'ready': it was handed over for the form.
   *  'sent': the user said they applied. */
  state: 'made' | 'ready' | 'sent'
  /** The words of the resume. They stay when the file is removed to save space. */
  resumeText?: string
  /** The user wants this file for good. */
  keepFile?: boolean
  /** When the user was first told that the file will go, and when it went (retention.ts). */
  noticeAt?: string
  /** What was handed over for the form, when a newer draft was kept after it. Only in this browser. */
  handed?: Pick<Saved, 'resume' | 'resumeText' | 'letter' | 'description'>
  fileRemovedAt?: string
  updatedAt: string
}

const DB = 'jobscoop'
const STORE = 'applications'

function open(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => void r.result.createObjectStore(STORE, { keyPath: 'id' })
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })
}

async function run<T>(mode: IDBTransactionMode, use: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((ok, no) => {
      const t = db.transaction(STORE, mode)
      const r = use(t.objectStore(STORE))
      t.oncomplete = () => ok(r.result)
      t.onerror = () => no(t.error)
      t.onabort = () => no(t.error)
    })
  } finally {
    db.close()
  }
}

export const getSaved = (id: string) => run<Saved | undefined>('readonly', (s) => s.get(id))
export const allSaved = () => run<Saved[]>('readonly', (s) => s.getAll())
export const savedIds = async () => new Set((await run<IDBValidKey[]>('readonly', (s) => s.getAllKeys())).map(String))
export const dropSaved = (id: string) => run('readwrite', (s) => s.delete(id))
export const putSaved = (a: Saved) => run('readwrite', (s) => s.put(a))
/** Keep a resume that was made. What was really sent for a job is never replaced by a later draft. */
export async function putMade(a: Saved): Promise<void> {
  const old = await getSaved(a.id)
  if (old?.state === 'sent') return
  if (a.state === 'made' && old) {
    const { resume, resumeText, letter, description } = old
    const handed = old.state === 'ready' ? { resume, resumeText, letter, description } : old.handed
    await putSaved({ ...a, ...(handed && { handed }) })
  } else await putSaved(a)
}

/** The user applied: turn what was prepared into what was sent. False when nothing was prepared. */
export async function markSent(id: string, now: Date): Promise<boolean> {
  const a = await getSaved(id)
  if (!a) return false
  // The form got what was handed over, not a draft made afterwards.
  const { handed, ...rest } = a
  if (a.state !== 'sent') await putSaved({ ...rest, ...handed, state: 'sent', appliedAt: now.toISOString(), updatedAt: now.toISOString() })
  return true
}

/** Keep a record the helper made. What it does not know is filled in from what we prepared. */
export async function keepRecord(r: AppRecord, now: Date): Promise<void> {
  const old = await getSaved(r.id)
  const drafts = old ? [old.handed ?? old, old] : []
  const same = r.resume ? drafts.find((d) => d.resume?.base64 === r.resume!.base64) : drafts[0]
  await putSaved({
    ...r,
    description: r.description || old?.description || '',
    resume: r.resume ?? (r.tailored ? (same?.resume ?? null) : null),
    state: 'sent',
    updatedAt: now.toISOString(),
    ...(r.tailored && same?.resumeText && { resumeText: same.resumeText }),
    ...(old?.keepFile && { keepFile: true }),
  })
}

/** The user applied without the helper: mark what was prepared as sent, or keep at least the job,
 *  its link and its full description, so it can be read after the job closes. */
export async function noteApplied(s: JobSnapshot, now: Date): Promise<void> {
  if (await markSent(s.id, now)) return
  const posting = await readPosting(s.id)
  const entry = { id: s.id, title: s.title, company: s.company, applyUrl: s.apply_url, description: posting.state === 'open' ? posting.text.slice(0, 60_000) : '', resume: null, letter: '', answers: [], tailored: false, appliedAt: now.toISOString() }
  try {
    checkRecord(entry)
  } catch {
    return // an entry typed by hand, without a real job id or link
  }
  await putSaved({ ...entry, state: 'sent', updatedAt: now.toISOString() })
}

/** Check an entry from an exported file. Throws when it is not valid. */
export function checkSaved(v: unknown): Saved {
  const { state, updatedAt, resumeText, keepFile, noticeAt: _notice, handed: _handed, fileRemovedAt, ...rest } = (v ?? {}) as Saved
  if (state !== 'made' && state !== 'ready' && state !== 'sent') throw new Error('An application in the file is not valid.')
  if (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))) throw new Error('An application in the file has no valid date.')
  return {
    ...checkRecord(rest),
    state,
    updatedAt,
    ...(typeof resumeText === 'string' && { resumeText: resumeText.slice(0, 40_000) }),
    ...(keepFile === true && { keepFile }),
    ...(typeof fileRemovedAt === 'string' && !Number.isNaN(Date.parse(fileRemovedAt)) && { fileRemovedAt }),
  }
}

/** Add entries from a file; the newer copy of the same job wins, but no file or choice to keep one is lost. */
export async function mergeSaved(list: Saved[]): Promise<number> {
  let added = 0
  for (const a of list) {
    const old = await getSaved(a.id)
    // What was really sent is never replaced by a draft, whatever the dates say.
    if (old?.state === 'sent' && a.state !== 'sent') continue
    const better = a.state === 'sent' && old && old.state !== 'sent'
    if (old && !better && Date.parse(old.updatedAt) >= Date.parse(a.updatedAt)) continue
    const keepFile = old?.keepFile || a.keepFile
    // The other device may have removed the file to save space: this one still has it.
    const mine = !a.resume && old?.resume && old.state === a.state ? { resume: old.resume, fileRemovedAt: undefined } : {}
    await putSaved({ ...a, ...mine, ...(keepFile && { keepFile }), ...(!a.resumeText && old?.state === a.state && old.resumeText && { resumeText: old.resumeText }) })
    added++
  }
  return added
}
