// One sync between this browser and the person's own Drive.
//
// A sync never changes a file in Drive. It reads the newest one ("state-..."), combines it with what
// is here, writes a new file and only then deletes the ones it has read. Two devices that sync
// in the same second therefore leave two files, and the next sync combines them: nothing is lost.
// Each saved application (resume, letter, description) is a file of its own ("app-...").
import type { Drive, DriveFile } from './drive'
import { Missing } from './drive'
import { fromParts, looksWiped, mergeDocs, readDoc, sameDoc, stamp, stable, toParts, writeDoc, type AppRef, type Conflict, type Doc, type LocalData, type Part } from './syncDoc'
import { allSaved, checkSaved, dropSaved, getSaved, putMade, putSaved, type Saved } from './vault'

/** The parts other than the applications, read and written where they live now. */
export interface Here {
  read: () => Omit<LocalData, 'apps'>
  /** `conflicts`: to be kept now, because once written the other text is nowhere else. */
  write: (d: ReturnType<typeof fromParts>, conflicts: Conflict[]) => void
}
export interface Memory {
  /** What this browser and Drive last had in common. */
  base: Doc
  head: string
  /** Applications that Drive has and we could not fetch yet. */
  owed: string[]
}
/** Signed out, or signed in as someone else, while a sync was running. */
export class Stopped extends Error {}
/** Someone deleted the copy in Drive. Putting it back unasked would be wrong. */
export class Emptied extends Error {}

const DAY = 86_400_000
const isHead = (f: DriveFile) => f.name.startsWith('state-')
const version = (a: Saved): AppRef => ({ u: a.updatedAt, s: a.state, f: '' })
const sameVersion = (a: AppRef | undefined, b: AppRef | undefined) => !!a && !!b && a.u === b.u && a.s === b.s

async function readHeads(drive: Drive, files: DriveFile[], memory: Memory | null): Promise<Map<string, Doc>> {
  const ids = files.filter(isHead).map((f) => f.id)
  if (memory && !ids.includes(memory.head)) ids.push(memory.head) // the list can lag behind
  const heads = new Map<string, Doc>()
  for (const id of ids) {
    try {
      heads.set(id, readDoc(await drive.read(id)))
    } catch (e) {
      if (!(e instanceof Missing)) throw e
    }
  }
  return heads
}

/** One application from Drive, or null when its file is gone or damaged. */
async function fetchApp(drive: Drive, file: string, id: string): Promise<Saved | null> {
  let text: string
  try {
    text = await drive.read(file)
  } catch (e) {
    if (e instanceof Missing) return null
    throw e
  }
  try {
    const a = checkSaved(JSON.parse(text))
    return a.id === id ? a : null
  } catch {
    return null
  }
}

export async function syncOnce(drive: Drive, here: Here, memory: Memory | null, dev: string, now: () => number = Date.now, still: () => boolean = () => true): Promise<{ memory: Memory; conflicts: Conflict[] }> {
  const check = () => {
    if (!still()) throw new Stopped('Stopped.')
  }
  const files = await drive.list()
  const heads = await readHeads(drive, files, memory)
  if (memory && !heads.size) throw new Emptied('The JobScoop copy in your Drive was deleted.')
  const base = memory?.base ?? null

  // Applications first, because reading and sending them takes time.
  const mine = new Map((await allSaved()).map((a) => [a.id, a]))
  const apps = new Map<string, AppRef>()
  for (const [id, a] of mine) {
    const ref = version(a)
    const known = [base, ...heads.values()].map((d) => d?.get(`app:${id}`)).find((p) => p && !p.d && sameVersion(p.v as unknown as AppRef, ref))
    if (!known) check()
    ref.f = known ? (known.v as unknown as AppRef).f : await drive.create('app-', JSON.stringify({ ...a, handed: undefined }))
    apps.set(id, ref)
  }

  check()
  // From here to `here.write` nothing waits, so the person cannot change anything in between.
  const parts = toParts({ ...here.read(), apps })
  const wiped = looksWiped(base, parts)
  // An application we could not fetch yet is not a change made here.
  const owed = new Set(memory?.owed)
  for (const id of owed) {
    const known = base?.get(`app:${id}`)
    const own = apps.get(id)
    if (own && known && !known.d && own.u <= (known.v as unknown as AppRef).u) parts.set(`app:${id}`, known.v!)
  }
  const conflicts: Conflict[] = []
  let doc = stamp(base, parts, dev, now(), (k) => wiped(k) || (k.startsWith('app:') && owed.has(k.slice(4))))
  for (const head of heads.values()) doc = mergeDocs(doc, head, base, dev, conflicts)
  const merged = fromParts(doc)
  here.write(merged, conflicts)

  const stillOwed: string[] = []
  /** Still what we read at the start. If not, the next sync looks at the change. */
  const untouched = async (id: string) => {
    const [cur, was] = [await getSaved(id), mine.get(id)]
    return stable(cur && version(cur)) === stable(was && version(was))
  }
  for (const [id, ref] of merged.apps) {
    if (sameVersion(apps.get(id), ref)) continue
    const a = await fetchApp(drive, ref.f, id)
    if (!a) stillOwed.push(id)
    else if (await untouched(id)) {
      // The other device may have removed an old file to save space. This one can keep it.
      const own = mine.get(id)
      const best = !a.resume && own?.resume && own.state === a.state ? { ...a, resume: own.resume, fileRemovedAt: undefined } : a
      // A draft must not replace what was already handed over for a form here.
      await (best.state === 'made' ? putMade(best) : putSaved(best))
    }
  }
  for (const id of mine.keys()) if (doc.get(`app:${id}`)?.d && (await untouched(id))) await dropSaved(id)

  let head = [...heads.keys()].at(-1) ?? ''
  check()
  if (heads.size !== 1 || !sameDoc(doc, heads.get(head)!)) head = await drive.create(`state-${now()}`, writeDoc(doc, now()))
  for (const id of heads.keys()) if (id !== head) await drive.remove(id)
  // Files of older versions. A new one may belong to a device that is syncing right now.
  const used = new Set([...merged.apps.values()].map((r) => r.f))
  for (const f of files) if (!isHead(f) && !used.has(f.id) && now() - Date.parse(f.createdTime) > DAY) await drive.remove(f.id)
  return { memory: { base: doc, head, owed: stillOwed }, conflicts }
}

/** Delete every JobScoop file from Drive. */
export async function emptyDrive(drive: Drive): Promise<void> {
  for (let round = 0; round < 5; round++) {
    const files = await drive.list()
    if (!files.length) return
    for (const f of files) await drive.remove(f.id)
  }
  if ((await drive.list()).length) throw new Error('Some files could not be deleted. Please try again.')
}

// ---- what we remember between syncs, in a database of its own ----

const DB = 'jobscoop-sync'
async function store<T>(mode: IDBTransactionMode, use: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => void r.result.createObjectStore('memory')
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })
  try {
    return await new Promise<T>((ok, no) => {
      const t = db.transaction('memory', mode)
      const r = use(t.objectStore('memory'))
      t.oncomplete = () => ok(r.result)
      t.onerror = t.onabort = () => no(t.error)
    })
  } finally {
    db.close()
  }
}
export async function readMemory(account: string): Promise<Memory | null> {
  const m = await store<{ account: string; base: [string, Part][]; head: string; owed: string[] } | undefined>('readonly', (s) => s.get('last'))
  return m && m.account === account ? { base: new Map(m.base), head: m.head, owed: m.owed } : null
}
export const writeMemory = (account: string, m: Memory) => store('readwrite', (s) => s.put({ account, base: [...m.base], head: m.head, owed: m.owed }, 'last'))
export const forgetMemory = () => store('readwrite', (s) => s.delete('last'))
