import { isPageOf, jobKey, NEEDS_PERSON, OWN_ADDRESS, ownFormUrl, systemOf } from '../../shared/job.ts'
import type { Group, JobPack } from '../../shared/messages.ts'
import { storeFor } from './forJob.ts'
import { formFrame, run } from './page.ts'
import { sentFrom, type Sent } from './record.ts'
import { getPack, load } from './store.ts'
import type { Row } from './types.ts'

/** Opening and filling one form of a group. Used by both ways to run a group. Nothing here, or in
 *  anything it uses, can press Submit: that code is reached only from autorun.ts. */

export type State = 'waiting' | 'working' | 'sent' | 'needs' | 'unclear' | 'not started' | 'ready' | 'open'
export interface Item {
  id: string
  title: string
  company: string
  state: State
  /** Why it needs the user, or what is happening. */
  why: string[]
  resume: string
  answers: { question: string; answer: string }[]
  tabId?: number
}
export const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function findFrame(tabId: number, ms: number, stopped: () => boolean): Promise<number | null> {
  for (const end = Date.now() + ms; Date.now() < end && !stopped(); await wait(700)) {
    const frame = await formFrame(tabId).catch(() => null)
    if (frame !== null) return frame
    // A login page will not turn into a form by itself.
    if (end - Date.now() < ms - 6000 && (await run<boolean>({ tabId, frameId: 0 }, 'wantsLogin').catch(() => false))) return null
  }
  return null
}

export interface Filled {
  at: { tabId: number; frameId: number }
  where: { url: string; key: string | null; title: string }
  rows: Row[]
  sent: Sent
  /** The files that were used, whatever JobScoop makes later. */
  pack: JobPack
}
export type Opened = { form: Filled } | { why: string; /** The form may still come, after the user does something. */ later?: true; stopped?: true }

/** Fill the form that `tabId` shows now, only when it is surely this job's. */
export async function fillTab(tabId: number, frameId: number, pack: JobPack): Promise<Opened> {
  const at = { tabId, frameId }
  const where = await run<Filled['where']>(at, 'where')
  const { store, pack: found } = await storeFor(where?.url ?? '')
  if (!where || !found || jobKey(found.id) !== jobKey(pack.id)) return { why: 'The page is not about this job' }
  const rows = await run<Row[]>(at, 'fill', store)
  const sent = rows && sentFrom(where, found, null, rows)
  return rows && sent ? { form: { at, where, rows, sent, pack: found } } : { why: 'The form went away while filling' }
}

export async function openAndFill(item: Item, pack: JobPack, stopped: () => boolean): Promise<Opened> {
  const tab = await chrome.tabs.create({ url: ownFormUrl(pack), active: true })
  if (tab.id === undefined) return { why: 'Chrome did not open the form' }
  const tabId = (item.tabId = tab.id)
  // A Zoho page shows the job first. Its button has another name at every company.
  const button = systemOf(pack.id) === 'zoho_recruit'
  const frameId = await findFrame(tabId, button ? 9000 : 20_000, stopped)
  if (stopped()) return { why: 'You pressed Stop', stopped: true }
  if (frameId !== null) return fillTab(tabId, frameId, pack)
  const login = await run<string[]>({ tabId, frameId: 0 }, 'account', { details: (await load()).details }).catch(() => null)
  if (login) return { why: 'It wants you to log in first', later: true }
  if (button) return { why: 'Press the apply button on the page. The helper then fills the form', later: true }
  return { why: 'No application form showed. The job may be closed' }
}

export async function itemsOf(group: Group): Promise<Item[]> {
  return Promise.all(group.jobs.map(async ({ id }) => {
    const p = await getPack(id)
    return { id, title: p?.title ?? id, company: p?.company ?? '', state: 'waiting' as const, why: [], resume: p?.resume.name ?? '', answers: [] }
  }))
}

/** The exact company addresses this group needs that Chrome has not allowed yet. */
export async function missingAddresses(packs: (JobPack | null)[]): Promise<string[]> {
  const wanted = new Set(packs.flatMap((p) => (p && OWN_ADDRESS.includes(systemOf(p.id)!) && isPageOf(p.applyUrl, p) ? [`${new URL(p.applyUrl).origin}/*`] : [])))
  const out: string[] = []
  for (const origin of wanted) if (!(await chrome.permissions.contains({ origins: [origin] }))) out.push(origin)
  return out
}
export const needsPerson = (id: string): boolean => NEEDS_PERSON.includes(systemOf(id)!)
