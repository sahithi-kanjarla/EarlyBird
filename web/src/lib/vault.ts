// What was sent for each job: the resume file, letter, answers and full description. Kept in this
// browser's IndexedDB (files are too big for localStorage), next to the Tracker entry of the same
// id. Each entry is plain JSON with a date, so it can be exported now and synced later.
import { checkRecord, type AppRecord } from '../../../shared/messages'

export interface Saved extends AppRecord {
  /** 'ready': the resume was made and handed over. 'sent': the user said they applied. */
  state: 'ready' | 'sent'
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

/** The user applied: turn what was prepared into what was sent. False when nothing was prepared. */
export async function markSent(id: string, now: Date): Promise<boolean> {
  const a = await getSaved(id)
  if (!a) return false
  if (a.state !== 'sent') await putSaved({ ...a, state: 'sent', appliedAt: now.toISOString(), updatedAt: now.toISOString() })
  return true
}

/** Keep a record the helper made. What it does not know is filled in from what we prepared. */
export async function keepRecord(r: AppRecord, now: Date): Promise<void> {
  const old = await getSaved(r.id)
  await putSaved({
    ...r,
    description: r.description || old?.description || '',
    resume: r.resume ?? (r.tailored ? (old?.resume ?? null) : null),
    state: 'sent',
    updatedAt: now.toISOString(),
  })
}

/** Check an entry from an exported file. Throws when it is not valid. */
export function checkSaved(v: unknown): Saved {
  const { state, updatedAt, ...rest } = (v ?? {}) as Saved
  if (state !== 'ready' && state !== 'sent') throw new Error('An application in the file is not valid.')
  if (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))) throw new Error('An application in the file has no valid date.')
  return { ...checkRecord(rest), state, updatedAt }
}

/** Add entries from a file; the newer copy of the same job wins. */
export async function mergeSaved(list: Saved[]): Promise<number> {
  let added = 0
  for (const a of list) {
    const old = await getSaved(a.id)
    if (old && Date.parse(old.updatedAt) >= Date.parse(a.updatedAt)) continue
    await putSaved(a)
    added++
  }
  return added
}
