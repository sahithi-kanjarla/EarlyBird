import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Bank } from './byok'
import { Missing, openDrive, SignedOut, type Drive } from './drive'
import { EMPTY_PROFILE, type Profile } from './profile'
import { Emptied, emptyDrive, Stopped, syncOnce, type Here, type Memory } from './sync'
import { combine, fromParts, readDoc, stamp, toParts, writeDoc, type Conflict, type Doc, type LocalData } from './syncDoc'
import { emptyTracker, importTracker, move, remove, setNote, syncSaved, type TrackerData } from './tracker'
import { allSaved, dropSaved, putSaved, type Saved } from './vault'

const DAY = 86_400_000

class FakeDrive implements Drive {
  files = new Map<string, { name: string; text: string; createdTime: string }>()
  n = 0
  clock = Date.parse('2026-12-24T10:00:00Z')
  beforeCreate: (() => Promise<void>) | null = null
  who = async () => 'user-1'
  list = async () => [...this.files].map(([id, f]) => ({ id, name: f.name, createdTime: f.createdTime }))
  read = async (id: string) => {
    const f = this.files.get(id)
    if (!f) throw new Missing('gone')
    return f.text
  }
  create = async (name: string, text: string) => {
    const hook = this.beforeCreate
    this.beforeCreate = null
    await hook?.()
    const id = `file${++this.n}`
    this.files.set(id, { name, text, createdTime: new Date(this.clock).toISOString() })
    return id
  }
  remove = async (id: string) => void this.files.delete(id)
}

const job = (id: string) => ({ id, title: `Role ${id}`, company: 'Acme', apply_url: `https://acme.example/${id}` })
/** One browser: its own data, its own memory of the last sync, and its own applications. */
class Device {
  profile: Profile | null = null
  bank: Bank | null = null
  template: string | null = null
  contact = { email: '', phone: '' }
  saved = new Set<string>()
  tracker: TrackerData = emptyTracker()
  apps: Saved[] = []
  memory: Memory | null = null
  conflicts: Conflict[] = []
  name: string
  drive: FakeDrive
  constructor(name: string, drive: FakeDrive) {
    this.name = name
    this.drive = drive
  }
  here: Here = {
    read: () => ({ profile: this.profile, bank: this.bank, template: this.template, contact: this.contact, saved: [...this.saved], tracker: this.tracker }),
    write: (d, found) => {
      this.conflicts.push(...found)
      const contact = d.contact as { email: string; phone: string } | null
      this.contact = contact ?? { email: '', phone: '' }
      const { applications: _, ...t } = importTracker(d.trackerFile)
      this.profile = d.profile as unknown as Profile | null
      this.bank = d.bank as unknown as Bank | null
      this.template = d.template
      this.saved = new Set(d.saved)
      // The app itself then keeps the Saved column and the saved list the same.
      this.tracker = syncSaved(t, this.saved, new Map(), this.now())
    },
  }
  now = () => new Date(this.drive.clock)
  save(id: string) {
    this.saved.add(id)
    this.tracker = syncSaved(this.tracker, this.saved, new Map([[id, job(id)]]), this.now())
  }
  unsave(id: string) {
    this.saved.delete(id)
    this.tracker = syncSaved(this.tracker, this.saved, new Map(), this.now())
  }
  async sync() {
    // The devices share one fake IndexedDB, so swap in this device's applications.
    for (const a of await allSaved()) await dropSaved(a.id)
    for (const a of this.apps) await putSaved(a)
    const r = await syncOnce(this.drive, this.here, this.memory, this.name, () => this.drive.clock)
    this.apps = await allSaved()
    this.memory = r.memory
    this.drive.clock += 1000
  }
}
const app = (id: string, at: string, state: Saved['state'] = 'ready', letter = ''): Saved => ({
  id, title: 'Role', company: 'Acme', applyUrl: 'https://jobs.lever.co/acme/1', description: 'Build it', resume: { name: 'A.pdf', type: 'application/pdf', base64: 'JVBERi0xLjQK' }, letter, answers: [], tailored: true, appliedAt: at, state, updatedAt: at,
})
const T = '2026-12-24T09:00:00.000Z'

describe('two devices and one Drive', () => {
  let drive: FakeDrive
  let a: Device
  let b: Device
  beforeEach(async () => {
    drive = new FakeDrive()
    a = new Device('aaaa', drive)
    b = new Device('bbbb', drive)
  })
  const rounds = async () => {
    for (const d of [a, b, a, b]) await d.sync()
  }

  it('brings everything to a new device', async () => {
    a.profile = { ...EMPTY_PROFILE, name: 'Asha Example', skills: ['Python'] }
    a.bank = { projects: [{ id: 'p', title: 'P', bullets: ['Did it'] }] }
    a.template = '\\documentclass{article}'
    a.save('lever:x:1')
    a.apps = [app('lever:x:1', T)]
    await a.sync()
    await b.sync()
    expect(b.profile).toEqual(a.profile)
    expect(b.bank).toEqual(a.bank)
    expect(b.template).toBe(a.template)
    expect(b.saved).toEqual(a.saved)
    expect(b.tracker.items).toEqual(a.tracker.items)
    expect(b.apps).toEqual(a.apps)
  })

  it('a draft from another device does not replace a resume handed over here', async () => {
    a.apps = [app('lever:x:1', T, 'ready', 'handed over')]
    await rounds()
    b.apps = [app('lever:x:1', '2026-12-24T10:00:00.000Z', 'made', 'newer draft')]
    await rounds()
    expect(a.apps[0]).toMatchObject({ state: 'made', letter: 'newer draft', handed: { letter: 'handed over' } })
    expect([...drive.files.values()].some((f) => JSON.stringify(f).includes('handed\\"'))).toBe(false)
  })

  it('writes nothing when nothing changed', async () => {
    a.save('1')
    await rounds()
    const before = [...drive.files.keys()]
    await rounds()
    expect([...drive.files.keys()]).toEqual(before)
  })

  it('keeps both sides when each device changed something else', async () => {
    a.save('1')
    await rounds()
    a.save('2')
    b.save('3')
    a.tracker = setNote(a.tracker, '1', 'call Priya')
    b.tracker = move(b.tracker, '1', 'applied', b.now())
    await rounds()
    expect([...a.saved].sort()).toEqual(['1', '2', '3'])
    expect(a.tracker.items['1']).toMatchObject({ stage: 'applied', note: 'call Priya' })
    expect(b.tracker).toEqual(a.tracker)
    expect(a.conflicts.concat(b.conflicts)).toEqual([])
  })

  it('keeps both notes when both devices wrote one', async () => {
    a.save('1')
    await rounds()
    a.tracker = setNote(a.tracker, '1', 'from phone')
    b.tracker = setNote(b.tracker, '1', 'from laptop')
    await rounds()
    expect(a.tracker.items['1'].note).toContain('from phone')
    expect(a.tracker.items['1'].note).toContain('from laptop')
    expect(b.tracker).toEqual(a.tracker)
  })

  it('passes deletions on, but a change beats a deletion', async () => {
    a.save('1')
    a.save('2')
    await rounds()
    a.unsave('1')
    a.unsave('2')
    b.tracker = move(b.tracker, '2', 'interview', b.now())
    await rounds()
    expect(Object.keys(a.tracker.items)).toEqual(['2'])
    expect(b.tracker).toEqual(a.tracker)
    expect(b.saved.has('1')).toBe(false)
  })

  it('tells the person when one line was changed on both, and keeps the other text', async () => {
    a.profile = { ...EMPTY_PROFILE, name: 'Asha', pay_floor: '5 LPA' }
    await rounds()
    a.profile = { ...a.profile!, pay_floor: '6 LPA', home_city: 'Pune' }
    b.profile = { ...b.profile!, pay_floor: '8 LPA', degree: 'B.Tech' }
    await rounds()
    expect(b.profile).toEqual(a.profile)
    expect(a.profile).toMatchObject({ home_city: 'Pune', degree: 'B.Tech' })
    const c = [...a.conflicts, ...b.conflicts]
    expect(c).toHaveLength(1)
    expect([c[0].kept, c[0].other].sort()).toEqual(['6 LPA', '8 LPA'])
  })

  it('loses nothing when both write at the same moment', async () => {
    a.save('1')
    await rounds()
    a.save('2')
    b.save('3')
    // B reads the same old file and writes while A is about to write.
    drive.beforeCreate = async () => {
      const mine = await allSaved()
      await b.sync()
      for (const x of await allSaved()) await dropSaved(x.id)
      for (const x of mine) await putSaved(x)
    }
    await a.sync()
    expect([...drive.files.values()].filter((f) => f.name.startsWith('state-'))).toHaveLength(2)
    await rounds()
    expect([...a.saved].sort()).toEqual(['1', '2', '3'])
    expect(b.saved).toEqual(a.saved)
    expect([...drive.files.values()].filter((f) => f.name.startsWith('state-'))).toHaveLength(1)
  })

  it('does not take a cleared browser for deletions', async () => {
    for (const id of ['1', '2', '3', '4']) a.save(id)
    await rounds()
    a.saved.clear()
    a.tracker = emptyTracker()
    await rounds()
    expect(Object.keys(a.tracker.items)).toHaveLength(4)
    expect(Object.keys(b.tracker.items)).toHaveLength(4)
  })

  it('puts two filled browsers together at the first sign-in', async () => {
    a.profile = { ...EMPTY_PROFILE, skills: ['Python', 'SQL'], home_city: 'Pune' }
    b.profile = { ...EMPTY_PROFILE, skills: ['SQL', 'React'], name: 'Asha' }
    a.save('1')
    b.save('2')
    await rounds()
    expect(a.profile).toMatchObject({ home_city: 'Pune', name: 'Asha' })
    expect([...a.profile!.skills].sort()).toEqual(['Python', 'React', 'SQL'])
    expect(b.profile).toEqual(a.profile)
    expect([...b.saved].sort()).toEqual(['1', '2'])
  })

  it('takes the newer application, and one that was sent over one that was only made', async () => {
    a.apps = [app('lever:x:1', T), app('lever:x:2', T)]
    await rounds()
    a.apps = [app('lever:x:1', '2026-12-24T09:30:00.000Z', 'ready', 'new letter'), app('lever:x:2', '2026-12-24T09:10:00.000Z', 'sent')]
    b.apps = [b.apps[0], app('lever:x:2', '2026-12-24T09:40:00.000Z', 'ready')]
    await rounds()
    expect(b.apps.map((x) => [x.id, x.letter, x.state])).toEqual([['lever:x:1', 'new letter', 'ready'], ['lever:x:2', '', 'sent']])
    expect(a.apps).toEqual(b.apps)
  })

  it('never deletes an application it could not fetch', async () => {
    a.apps = [app('lever:x:1', T)]
    await a.sync()
    const id = [...drive.files].find(([, f]) => f.name === 'app-')![0]
    const f = drive.files.get(id)!
    drive.files.delete(id)
    await b.sync()
    expect(b.apps).toEqual([])
    await b.sync()
    drive.files.set(id, f)
    await b.sync()
    expect(b.apps).toHaveLength(1)
    await a.sync()
    expect(a.apps).toHaveLength(1)
  })

  it('an old copy here does not replace a newer one it could not fetch', async () => {
    a.apps = [app('lever:x:1', T)]
    await rounds()
    a.apps = [app('lever:x:1', '2026-12-24T09:30:00.000Z', 'ready', 'newer')]
    await a.sync()
    const [id, f] = [...drive.files].filter(([, x]) => x.name === 'app-').at(-1)!
    drive.files.delete(id)
    await b.sync()
    await b.sync()
    drive.files.set(id, f)
    await rounds()
    expect(a.apps[0].letter).toBe('newer')
    expect(b.apps[0].letter).toBe('newer')
  })

  it('cleans up old application files after a day, not before', async () => {
    a.apps = [app('lever:x:1', T)]
    await a.sync()
    a.apps = [app('lever:x:1', '2026-12-24T09:30:00.000Z')]
    await a.sync()
    const count = () => [...drive.files.values()].filter((f) => f.name === 'app-').length
    expect(count()).toBe(2)
    drive.clock += 2 * DAY
    await a.sync()
    expect(count()).toBe(1)
  })

  it('does not let old data in a joining browser win', async () => {
    a.profile = { ...EMPTY_PROFILE, pay_floor: '9 LPA' }
    a.save('1')
    a.tracker = move(a.tracker, '1', 'interview', a.now())
    await a.sync()
    b.profile = { ...EMPTY_PROFILE, pay_floor: '5 LPA' }
    b.tracker = move(b.tracker, '1', 'applied', new Date('2026-11-01T00:00:00Z'), job('1'))
    drive.clock += DAY
    await rounds()
    expect(b.tracker.items['1'].stage).toBe('interview')
    expect(b.profile.pay_floor).toBe('9 LPA')
    expect(a.tracker).toEqual(b.tracker)
  })

  it('passes on a deleted email and a follow-up time set back to the default', async () => {
    a.contact = { email: 'a@example.com', phone: '1' }
    a.tracker = { ...a.tracker, followUpDays: 10 }
    await rounds()
    expect(b.contact.email).toBe('a@example.com')
    expect(b.tracker.followUpDays).toBe(10)
    b.contact = { email: '', phone: '' }
    b.tracker = { ...b.tracker, followUpDays: 7 }
    b.save('1')
    await rounds()
    expect(a.contact.email).toBe('')
    expect(a.tracker.followUpDays).toBe(7)
  })

  it('has told the person about a conflict even when saving to Drive then fails', async () => {
    a.profile = { ...EMPTY_PROFILE, pay_floor: '5 LPA' }
    await rounds()
    a.profile = { ...a.profile, pay_floor: '6 LPA' }
    await a.sync()
    b.profile = { ...b.profile!, pay_floor: '8 LPA' }
    drive.beforeCreate = async () => Promise.reject(new Error('offline'))
    await expect(b.sync()).rejects.toThrow('offline')
    expect(b.conflicts).toHaveLength(1)
  })

  it('writes nothing anywhere once the person signed out', async () => {
    a.save('1')
    await a.sync()
    const before = [...drive.files.keys()]
    a.save('2')
    await expect(syncOnce(drive, a.here, a.memory, a.name, Date.now, () => false)).rejects.toBeInstanceOf(Stopped)
    expect([...drive.files.keys()]).toEqual(before)
  })

  it('does not take emptied storage for a deleted profile', async () => {
    a.profile = { ...EMPTY_PROFILE, name: 'Asha' }
    a.contact = { email: 'a@example.com', phone: '' }
    await rounds()
    a.profile = null
    a.contact = { email: '', phone: '' }
    await rounds()
    expect(b.profile?.name).toBe('Asha')
    expect(a.profile).toEqual(b.profile)
  })

  it('keeps a file here that the other device removed to save space', async () => {
    a.apps = [app('lever:x:1', T)]
    await rounds()
    b.apps = [{ ...b.apps[0], resume: null, updatedAt: '2026-12-24T09:30:00.000Z' }]
    await rounds()
    expect(a.apps[0].resume).not.toBeNull()
  })

  it('stops, and puts nothing back, when the copy in Drive was deleted', async () => {
    a.save('1')
    await rounds()
    await emptyDrive(drive)
    expect(drive.files.size).toBe(0)
    await expect(b.sync()).rejects.toBeInstanceOf(Emptied)
    expect(drive.files.size).toBe(0)
    expect(b.saved.has('1')).toBe(true)
  })

  it('changes nothing here when the file in Drive is damaged or from a newer version', async () => {
    a.save('1')
    await a.sync()
    const f = [...drive.files.values()].find((x) => x.name.startsWith('state-'))!
    b.save('2')
    for (const text of ['{}', 'nonsense', '{"jobscoop":2,"parts":[]}', '{"jobscoop":1,"parts":[["item:1",{"t":1,"s":{"x":1},"v":{"id":"1","stage":"nope"}}]]}']) {
      f.text = text
      await expect(b.sync()).rejects.toThrow()
      expect([...b.saved]).toEqual(['2'])
    }
  })

  it('ends up the same on every device after any mix of changes', async () => {
    let seed = 7
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const c = new Device('cccc', drive)
    const all = [a, b, c]
    const everSaved = new Set<string>()
    const removed = new Set<string>()
    for (let i = 0; i < 400; i++) {
      const d = all[rnd(3)]
      const id = String(rnd(12))
      const what = rnd(6)
      if (what === 0) {
        d.save(id)
        everSaved.add(id)
      } else if (what === 1 && d.saved.has(id)) {
        d.unsave(id)
        removed.add(id)
      }
      else if (what === 2) d.tracker = move(d.tracker, id, (['applied', 'interview', 'rejected'] as const)[rnd(3)], d.now())
      else if (what === 3) d.tracker = setNote(d.tracker, id, `note ${i}`)
      else if (what === 4 && rnd(4) === 0) {
        d.tracker = remove(d.tracker, id)
        d.saved.delete(id)
        removed.add(id)
      } else await d.sync()
    }
    for (let i = 0; i < 3; i++) for (const d of all) await d.sync()
    expect(b.tracker).toEqual(a.tracker)
    expect(c.tracker).toEqual(a.tracker)
    expect([...b.saved].sort()).toEqual([...a.saved].sort())
    for (const id of everSaved) if (!removed.has(id)) expect(a.tracker.items[id]).toBeTruthy()
    expect([...drive.files.values()].filter((f) => f.name.startsWith('state-'))).toHaveLength(1)
  })
})

describe('what goes to Drive', () => {
  const data: LocalData = { profile: EMPTY_PROFILE, bank: null, template: null, contact: { email: '', phone: '' }, saved: ['1'], tracker: { ...emptyTracker(), followUpDays: 9 }, apps: new Map() }
  it('holds only the listed kinds of data', () => {
    const kinds = new Set([...toParts({ ...data, bank: { projects: [] }, contact: { email: 'a@b.c', phone: '' } }).keys()].map((k) => k.split(':')[0]))
    expect([...kinds].sort()).toEqual(['bank', 'contact', 'profile', 'saved', 'tracker'])
  })
  it('comes back the same from a file, and forgets old deletions', () => {
    const doc = stamp(null, toParts(data), 'd', 1000)
    expect(readDoc(writeDoc(doc, 1000))).toEqual(doc)
    const later = stamp(doc, new Map(), 'd', 2000)
    expect(fromParts(later).saved).toEqual([])
    expect(readDoc(writeDoc(later, 2000)).size).toBe(doc.size)
    expect(readDoc(writeDoc(later, 2000 + 200 * DAY)).has('saved:1')).toBe(false)
  })
  it('cannot be used to change how objects work', () => {
    const lost: Conflict[] = []
    const bad = JSON.parse('{"a":1,"__proto__":{"x":1}}')
    const out = combine(undefined, bad, { a: 2 }, '', lost) as object
    expect((out as { x?: number }).x).toBeUndefined()
    const doc: Doc = readDoc('{"jobscoop":1,"parts":[["__proto__",{"t":1,"s":{"d":1},"v":1}]]}')
    expect(doc.get('__proto__')?.v).toBe(1)
    expect(({} as { v?: number }).v).toBeUndefined()
  })
})

describe('Google Drive calls', () => {
  const answers = (...list: Response[]) => {
    const seen: [string, RequestInit][] = []
    return { seen, fetcher: (async (u: string, i: RequestInit) => (seen.push([u, i]), list.shift()!)) as unknown as typeof fetch }
  }
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status })
  it('uses only the hidden app folder', async () => {
    const f = answers(json({ files: [{ id: '1', name: 'state-1', createdTime: T }], nextPageToken: 'n' }), json({ files: [] }), json({ id: 'new' }))
    const d = openDrive(() => 'tok', f.fetcher)
    expect(await d.list()).toHaveLength(1)
    expect(await d.create('state-2', '{"x":1}')).toBe('new')
    expect(f.seen[0][0]).toContain('spaces=appDataFolder')
    expect(f.seen[1][0]).toContain('pageToken=n')
    expect(f.seen[2][1].body).toContain('"parents":["appDataFolder"]')
    expect((f.seen[2][1].headers as Record<string, string>).Authorization).toBe('Bearer tok')
  })
  it('waits and tries again when Google is busy, and asks to sign in again when the pass is over', async () => {
    const f = answers(json({}, 503), json({}, 429), json({ files: [] }), json({}, 401))
    const d = openDrive(() => 'tok', f.fetcher, async () => undefined)
    expect(await d.list()).toEqual([])
    await expect(d.list()).rejects.toBeInstanceOf(SignedOut)
    await expect(openDrive(() => null, f.fetcher).list()).rejects.toBeInstanceOf(SignedOut)
  })
  it('says plainly when the storage is full', async () => {
    const f = answers(json({ error: { errors: [{ reason: 'storageQuotaExceeded' }] } }, 403))
    await expect(openDrive(() => 't', f.fetcher).create('a', 'b')).rejects.toThrow(/storage is full/)
  })
  it('deleting something that is gone is fine', async () => {
    const f = answers(json({}, 404))
    await expect(openDrive(() => 't', f.fetcher).remove('x')).resolves.toBeUndefined()
  })
})
