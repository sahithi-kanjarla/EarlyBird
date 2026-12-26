import { jobKey } from '../../shared/job.ts'
import { checkRecord, recordKey, type Answered, type AppRecord, type Group, type JobPack, type OpenQuestions, type ProfileDetails } from '../../shared/messages.ts'
import { AUTO_OFF, LIMITS, type Applied } from './auto.ts'
import { EMPTY, type AutoSettings, type Settings, type Store } from './types.ts'

/** Everything lives in this browser (`chrome.storage.local`). Each job has keys of its own, so
 *  two parts of the helper never overwrite each other's work. */
type Mine = Pick<Store, 'details' | 'resume' | 'answers'>
export const DEFAULTS: Settings = { autoStart: false, auto: AUTO_OFF }
const PACK = 'pack:'
const RECORD = 'record:'
const OPEN = 'open:'
const APPROVED = 'approved:'
const MAX_PACKS = 40
const DAYS_30 = 30 * 86_400_000

export async function load(): Promise<Mine> {
  const s = (await chrome.storage.local.get(['details', 'resume', 'answers'])) as Partial<Mine>
  return { details: { ...EMPTY, ...s.details }, resume: s.resume ?? null, answers: s.answers ?? {} }
}
export const save = (part: Partial<Mine>): Promise<void> => chrome.storage.local.set(part)
export const clear = (): Promise<void> => chrome.storage.local.clear()

export async function settings(): Promise<Settings> {
  const { settings: s } = await chrome.storage.local.get('settings')
  const kept = s as Partial<Settings> | undefined
  return { ...DEFAULTS, ...kept, auto: tidyAuto(kept?.auto) }
}
/** Numbers outside the allowed range fall back to the careful default. */
export function tidyAuto(a: Partial<AutoSettings> | undefined): AutoSettings {
  const num = (k: keyof typeof LIMITS): number => {
    const v = a?.[k]
    return typeof v === 'number' && v >= LIMITS[k][0] && v <= LIMITS[k][1] ? Math.round(v) : AUTO_OFF[k]
  }
  return { on: a?.on === true, perDay: num('perDay'), perCompany: num('perCompany'), minScore: num('minScore') }
}
export const saveSettings = async (part: Partial<Settings>): Promise<void> =>
  chrome.storage.local.set({ settings: { ...(await settings()), ...part } })

async function all<T>(prefix: string): Promise<[string, T][]> {
  return Object.entries(await chrome.storage.local.get(null)).filter(([k]) => k.startsWith(prefix)) as [string, T][]
}

// ---- One job's resume and approved answers ----

export const packs = async (): Promise<JobPack[]> =>
  (await all<JobPack>(PACK)).map(([, p]) => p).sort((a, b) => b.madeAt.localeCompare(a.madeAt))
export async function getPack(id: string): Promise<JobPack | null> {
  const key = PACK + jobKey(id)
  return ((await chrome.storage.local.get(key))[key] as JobPack | undefined) ?? null
}
export async function putPack(p: JobPack, now = Date.now()): Promise<void> {
  await chrome.storage.local.set({ [PACK + jobKey(p.id)]: p })
  // Keep the newest; a resume nobody used for 30 days is not needed any more.
  const old = (await packs()).filter((x, i) => i >= MAX_PACKS || now - Date.parse(x.madeAt) > DAYS_30)
  if (old.length) await chrome.storage.local.remove(old.map((x) => PACK + jobKey(x.id)))
}
export const dropPack = (id: string): Promise<void> => chrome.storage.local.remove(PACK + jobKey(id))

export async function approvedFor(id: string): Promise<Answered[]> {
  const key = APPROVED + jobKey(id)
  return ((await chrome.storage.local.get(key))[key] as Answered[] | undefined) ?? []
}
export async function approve(id: string, list: Answered[]): Promise<void> {
  const fresh = list.map((a) => a.question)
  const kept = (await approvedFor(id)).filter((a) => !fresh.includes(a.question))
  await chrome.storage.local.set({ [APPROVED + jobKey(id)]: [...kept, ...list] })
}
export const approvedKey = (id: string): string => APPROVED + jobKey(id)

const DRAFT = 'draft:'
export const draftKey = (id: string): string => DRAFT + jobKey(id)
/** AI drafts wait here only until the open form has them. */
export async function putDrafts(id: string, list: Answered[]): Promise<void> {
  const key = draftKey(id)
  const before = ((await chrome.storage.local.get(key))[key] as Answered[] | undefined) ?? []
  await chrome.storage.local.set({ [key]: [...before.filter((b) => !list.some((x) => x.question === b.question)), ...list] })
}
export async function takeDrafts(id: string): Promise<Answered[]> {
  const key = draftKey(id)
  const list = ((await chrome.storage.local.get(key))[key] as Answered[] | undefined) ?? []
  if (list.length) await chrome.storage.local.remove(key)
  return list
}
/** Details from the web app fill empty boxes only. The two course dates follow the web app, where
 *  the user keeps them. */
export async function addDetails(found: ProfileDetails): Promise<void> {
  const { details } = await load()
  const next = { ...details }
  for (const [k, v] of Object.entries(found) as [keyof ProfileDetails, string][]) if (!next[k] || k === 'eduStart' || k === 'eduEnd') next[k] = v
  if (JSON.stringify(next) !== JSON.stringify(details)) await save({ details: next })
}

export const dropOpen = (id: string): Promise<void> => chrome.storage.local.remove(OPEN + jobKey(id))
export const putOpen = (o: OpenQuestions): Promise<void> => chrome.storage.local.set({ [OPEN + jobKey(o.id)]: o })
export async function getOpen(id: string): Promise<OpenQuestions | null> {
  const key = OPEN + jobKey(id)
  return ((await chrome.storage.local.get(key))[key] as OpenQuestions | undefined) ?? null
}

// ---- Applications waiting for the Tracker ----

/** Keep what was sent until the web app has it. Checked first, so one bad value cannot block
 *  the others. Without room for the file, the rest is kept. */
export async function addRecord(r: AppRecord): Promise<void> {
  const good = checkRecord(r)
  const key = RECORD + recordKey(good)
  try {
    await chrome.storage.local.set({ [key]: good })
  } catch {
    await chrome.storage.local.set({ [key]: { ...good, resume: null } })
  }
  const known = (await applied()).find((a) => jobKey(a.id) === jobKey(good.id))
  await putApplied({ id: good.id, title: good.title, company: good.company, at: known?.at ?? good.appliedAt, how: known?.how ?? 'you', state: 'sent' })
}

// ---- Every application, so none is sent twice. Stays after the web app has the record. ----

const APPLIED = 'applied:'
export const applied = async (): Promise<Applied[]> => (await all<Applied>(APPLIED)).map(([, a]) => a)
export const putApplied = (a: Applied): Promise<void> => chrome.storage.local.set({ [APPLIED + jobKey(a.id)]: a })
/** Only for an entry whose Submit was surely not pressed. */
export const dropApplied = (id: string): Promise<void> => chrome.storage.local.remove(APPLIED + jobKey(id))

/** The jobs the user ticked in the web app, waiting for this helper's own window. */
export const putGroup = (g: Group): Promise<void> => chrome.storage.local.set({ group: g })
export const getGroup = async (): Promise<Group | null> => ((await chrome.storage.local.get('group')).group as Group | undefined) ?? null
export const records = async (): Promise<AppRecord[]> =>
  (await all<AppRecord>(RECORD)).map(([, r]) => r).sort((a, b) => a.appliedAt.localeCompare(b.appliedAt)).slice(0, 100)
/** The web app has these now: remove them, and what was only needed to apply. */
export async function clearRecords(keys: string[]): Promise<void> {
  const mine = (await records()).filter((r) => keys.includes(recordKey(r)))
  await chrome.storage.local.remove(mine.flatMap((r) => [RECORD + recordKey(r), PACK + jobKey(r.id), OPEN + jobKey(r.id), APPROVED + jobKey(r.id), DRAFT + jobKey(r.id)]))
}
