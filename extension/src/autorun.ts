import { jobKey, ownFormUrl } from '../../shared/job.ts'
import type { Group, JobPack } from '../../shared/messages.ts'
import { whyNotThisForm, whyNotThisJob, type PageFacts } from './auto.ts'
import { storeFor } from './forJob.ts'
import { formFrame, run, runSubmitter } from './page.ts'
import { sentFrom, toRecord } from './record.ts'
import { addRecord, applied, dropApplied, getPack, load, putApplied, settings } from './store.ts'
import type { Before, Outcome, Pressed } from './submit.ts'
import type { Row } from './types.ts'

export type State = 'waiting' | 'working' | 'sent' | 'needs' | 'unclear' | 'not started'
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

/** What the window shows and lets the user do while a run goes on. */
export interface Screen {
  show(items: Item[]): void
  /** Seconds left before Submit, or null when no countdown runs. */
  count(left: number | null, item: Item): void
  stopped(): boolean
  cancelled(): boolean
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
export const SECONDS = 10

async function findFrame(tabId: number, ms: number, stopped: () => boolean): Promise<number | null> {
  for (const end = Date.now() + ms; Date.now() < end && !stopped(); await wait(700)) {
    const frame = await formFrame(tabId).catch(() => null)
    if (frame !== null) return frame
    // A login page will not turn into a form by itself.
    if (end - Date.now() < ms - 6000 && (await run<boolean>({ tabId, frameId: 0 }, 'wantsLogin').catch(() => false))) return null
  }
  return null
}

/** One job, from opening its form to a clear result. Returns the state and the reasons. */
async function one(item: Item, group: Group, screen: Screen): Promise<{ state: State; why: string[] }> {
  const needs = (...why: string[]): { state: State; why: string[] } => ({ state: 'needs', why })
  const jobRule = async (): Promise<string | null> =>
    whyNotThisJob({ settings: (await settings()).auto, group, id: item.id, pack: await getPack(item.id), applied: await applied(), now: new Date() })
  const no = await jobRule()
  if (no) return needs(no)
  const pack = (await getPack(item.id)) as JobPack

  const tab = await chrome.tabs.create({ url: ownFormUrl(pack), active: true })
  if (tab.id === undefined) return needs('Chrome did not open the form')
  const tabId = (item.tabId = tab.id)
  const frameId = await findFrame(tabId, 20_000, screen.stopped)
  if (screen.stopped()) return { state: 'not started', why: ['You pressed Stop'] }
  if (frameId === null) {
    const login = await run<string[]>({ tabId, frameId: 0 }, 'account', { details: (await load()).details }).catch(() => null)
    return needs(login ? 'It wants you to log in first' : 'No application form showed. The job may be closed')
  }
  const at = { tabId, frameId }
  const where = await run<{ url: string; key: string | null; title: string }>(at, 'where')
  const { store, pack: found } = await storeFor(where?.url ?? '')
  if (!where || !found || jobKey(found.id) !== jobKey(item.id)) return needs('The page is not about this job')
  const rows = await run<Row[]>(at, 'fill', store)
  if (!rows) return needs('The form went away while filling')
  const sent = sentFrom(where, pack, null, rows)
  item.answers = sent?.answers ?? []

  const job = { id: pack.id, applyUrl: pack.applyUrl }
  const page = await runSubmitter<PageFacts>(at, 'facts', job)
  if (!page || !sent) return needs('The form could not be read')
  const why = whyNotThisForm(rows, page, pack)
  if (why.length) return needs(...why)

  for (let left = SECONDS; left > 0; left--) {
    screen.count(left, item)
    // Steps shorter than a second, so Stop and Cancel work at once.
    for (let i = 0; i < 4; i++) {
      if (screen.stopped() || screen.cancelled() || (await runSubmitter<boolean>(at, 'countdown', left)) !== false) {
        await runSubmitter(at, 'countdown', null).catch(() => null)
        return needs(screen.stopped() ? 'You pressed Stop' : 'You cancelled it')
      }
      await wait(230)
    }
  }
  // A Cancel in the very last moment counts too, here or on the page.
  const onPage = await runSubmitter<boolean>(at, 'countdown', null)
  if (onPage !== false || screen.stopped() || screen.cancelled()) return needs(screen.stopped() ? 'You pressed Stop' : 'You cancelled it')

  // Everything once more: a setting, a limit or another window may have changed meanwhile.
  const late = await jobRule()
  if (late) return needs(late)
  if (screen.stopped() || screen.cancelled()) return needs('You cancelled it')
  const entry = { id: pack.id, title: pack.title, company: pack.company, at: new Date().toISOString(), how: 'auto' as const }
  await putApplied({ ...entry, state: 'sending' })
  const pressed = await runSubmitter<Pressed>(at, 'press', { job, resume: pack.resume.name, answers: Object.fromEntries(rows.map((r) => [r.id, r.value])) }).catch(() => null)
  if (pressed && !pressed.pressed) {
    await dropApplied(pack.id)
    return needs(pressed.why)
  }
  const result = pressed ? await readOutcome(at, pressed.before) : null
  if (result?.state === 'sent') {
    await putApplied({ ...entry, state: 'sent' })
    await addRecord(toRecord(sent, pack, null, new Date(entry.at)))
    await chrome.tabs.remove(tabId).catch(() => undefined)
    return { state: 'sent', why: [] }
  }
  if (result?.state === 'rejected') {
    await putApplied({ ...entry, state: 'rejected' })
    return needs(`The site did not accept it: ${result.note}`)
  }
  await putApplied({ ...entry, state: 'unclear' })
  if (result?.state === 'captcha') return needs(`${result.note}. Finish it in its tab`)
  return { state: 'unclear', why: ['We could not see if it was sent. Look at its tab and your email. It is never sent again by itself'] }
}

async function readOutcome(at: { tabId: number; frameId: number }, before: Before): Promise<Outcome | null> {
  let last: Outcome | null = null
  for (const end = Date.now() + 15_000; Date.now() < end; await wait(600)) {
    // The page may be loading, or have gone to an address we may not read.
    last = await runSubmitter<Outcome>(at, 'outcome', before).catch(() => null)
    if (last && last.state !== 'waiting') return last
  }
  return last
}

export async function itemsOf(group: Group): Promise<Item[]> {
  return Promise.all(group.jobs.map(async ({ id }) => {
    const p = await getPack(id)
    return { id, title: p?.title ?? id, company: p?.company ?? '', state: 'waiting' as const, why: [], resume: p?.resume.name ?? '', answers: [] }
  }))
}

/** Go through the group, one form at a time. */
export async function runGroup(group: Group, items: Item[], screen: Screen): Promise<void> {
  for (const item of items) {
    if (screen.stopped()) {
      Object.assign(item, { state: 'not started', why: ['You pressed Stop'] })
      continue
    }
    Object.assign(item, { state: 'working', why: ['Filling the form'] })
    screen.show(items)
    const done = await one(item, group, screen).catch(async (e: unknown): Promise<{ state: State; why: string[] }> => {
      // Something broke. If Submit may have been pressed, it stays "unclear" and is never tried again.
      const entry = (await applied()).find((a) => jobKey(a.id) === jobKey(item.id) && a.state === 'sending')
      if (entry) await putApplied({ ...entry, state: 'unclear' })
      return entry ? { state: 'unclear', why: ['We could not see if it was sent. Check its tab and your email'] }
        : { state: 'needs', why: [`Something went wrong: ${e instanceof Error ? e.message : String(e)}`] }
    })
    screen.count(null, item)
    Object.assign(item, done)
    screen.show(items)
  }
}
