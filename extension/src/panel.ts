import { keyFromUrl } from '../../shared/job.ts'
import type { JobPack } from '../../shared/messages.ts'
import { byId, el } from './dom.ts'
import { askForDrafts, useDrafts } from './drafts.ts'
import { packFor, storeFor } from './forJob.ts'
import { sameForm, sentFrom, slugOf, toRecord, type Sent } from './record.ts'
import { formFrame, run } from './page.ts'
import { exactKey } from './scan.ts'
import { SITE } from './site.ts'
import { addRecord, approvedKey, draftKey, load, putOpen, save, settings } from './store.ts'
import type { Row, Status } from './types.ts'

const GROUPS: { title: string; has: Status[]; dot: string; open: boolean }[] = [
  { title: 'Needs you', has: ['needs'], dot: 'red', open: true },
  { title: 'Please check', has: ['check'], dot: 'yellow', open: true },
  { title: 'Only you can answer', has: ['yours'], dot: 'grey', open: true },
  { title: 'Filled', has: ['filled', 'kept'], dot: 'green', open: false },
  { title: 'Optional, left empty', has: ['optional'], dot: 'none', open: false },
]
interface Where { url: string; key: string | null; title: string }
interface Filled { tabId: number; frameId: number; rows: Row[]; where: Where; pack: JobPack | null }

let current: Filled | null = null
/** The tab where the user is logging in; the helper goes on when the form shows. */
let waiting: { tabId: number; until: number } | null = null
let busy = false
const tried = new Set<string>()
const opened = new Map<string, boolean>()
const savedNow = new Set<string>()
const message = byId('message')
const fillButton = byId<HTMLButtonElement>('fill')

const say = (text: string): void => { message.textContent = text }
// `?tab=` lets the browser tests open the panel as a page of its own.
const fixedTab = Number(new URLSearchParams(location.search).get('tab')) || undefined
const activeTab = async (): Promise<number | undefined> =>
  fixedTab ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id

const isReady = async (): Promise<boolean> => {
  const { details } = await load()
  return !!(details.email || details.firstName)
}

async function fill(): Promise<void> {
  if (busy) return
  busy = true
  fillButton.disabled = true
  try {
    const tabId = await activeTab()
    if (tabId === undefined) return
    if (!(await isReady())) return say('First add your details and resume in Settings. It takes a few minutes, once.')
    say('Filling the form…')
    const frameId = await formFrame(tabId)
    if (frameId === null) return await noForm(tabId)
    waiting = null
    const where = await run<Where>({ tabId, frameId }, 'where')
    if (!where) return say('The page changed. Wait for the form to show, then try again.')
    const { store, pack } = await storeFor(where.url)
    const rows = await run<Row[]>({ tabId, frameId }, 'fill', store)
    if (!rows) return say('The form went away while filling. Reload the page and try again.')
    current = { tabId, frameId, rows, where, pack }
    savedNow.clear()
    if (pack) await askForDrafts(pack.id, pack, rows)
    await remember()
    await showJob()
    render()
  } catch (e) {
    say(/cannot access|permission|must request/i.test(String(e))
      ? 'Click the JobScoop icon in the toolbar on this page first, then press Fill.'
      : `Something went wrong: ${e instanceof Error ? e.message : String(e)}`)
  } finally {
    busy = false
    fillButton.disabled = false
  }
}

/** No application here: maybe a page that asks the user to log in first. */
async function noForm(tabId: number): Promise<void> {
  const top = { tabId, frameId: 0 }
  const filled = await run<string[]>(top, 'account', { details: (await load()).details })
  if (!filled) return say('No application form found here. Open the job’s Apply page, wait for the form to show, then try again.')
  waiting = { tabId, until: Date.now() + 15 * 60_000 }
  say(`This site wants you to log in first. ${filled.length ? `Filled: ${filled.join(', ')}. ` : ''}Do the rest yourself: password, email code, terms and the button. When the application form shows, the helper goes on.`)
}

// ---- Which resume, and "I submitted it" ----

/** Says which resume this page gets. Reads only the tab's address. */
async function showJob(): Promise<void> {
  const box = byId('job')
  const tabId = await activeTab()
  const url = current?.where.url ?? (tabId === undefined ? '' : ((await chrome.tabs.get(tabId).catch(() => null))?.url ?? ''))
  const pack = url ? await packFor(url) : null
  const { resume } = await load()
  box.replaceChildren(...(pack
    ? [el('span', { class: 'label', text: 'Resume made for this job' }), el('span', { class: 'note', text: `${pack.title} at ${pack.company}: ${pack.resume.name}` })]
    : resume && (current || (url && keyFromUrl(url))) ? [el('span', { class: 'label', text: 'Your common resume' }), el('span', { class: 'note', text: resume.name })] : []))
  box.hidden = !box.childElementCount
}

const sentKey = (tabId: number): string => `sent:${tabId}`
/** Keep what is on the form now, so it can be saved after the page has moved on. */
async function remember(): Promise<void> {
  if (!current) return
  const sent = sentFrom(current.where, current.pack, (await load()).resume, current.rows)
  if (sent) await chrome.storage.session.set({ [sentKey(current.tabId)]: sent })
}

async function askSent(): Promise<void> {
  const box = byId('sent')
  const tabId = await activeTab()
  const key = tabId === undefined ? '' : sentKey(tabId)
  const sent = key ? ((await chrome.storage.session.get(key))[key] as Sent | undefined) : undefined
  box.hidden = !sent
  if (!sent) return
  const done = async (): Promise<void> => {
    await remember()
    const now = ((await chrome.storage.session.get(key))[key] as Sent | undefined) ?? sent
    await addRecord(toRecord(now, new Date(), (await load()).resume))
    await chrome.storage.session.remove(key)
    box.replaceChildren(
      el('p', { text: 'Saved: the resume, your answers and the job. JobScoop moves it to Applied.' }),
      el('button', { type: 'button', class: 'small', text: 'Open my Tracker', on: () => void chrome.tabs.create({ url: `${SITE}#/tracker` }) }))
  }
  box.replaceChildren(
    el('p', { text: current ? 'Pressed Submit and it was accepted?' : `Did you submit your application to ${sent.company}?` }),
    el('div', { class: 'row' },
      el('button', { type: 'button', class: 'small', text: 'Yes, mark as applied', on: () => void done().catch((e: unknown) => say(`Could not save it: ${e instanceof Error ? e.message : String(e)}`)) }),
      current ? null : el('button', { type: 'button', class: 'small quiet', text: 'No', on: () => void chrome.storage.session.remove(key).then(askSent) })))
}

/** Send the written questions to the web app, where the user can write or draft the answers. */
async function writeAnswers(at: Filled, rows: Row[]): Promise<void> {
  const id = at.pack?.id ?? at.where.key
  if (!id) return
  const trim = (s: string, n: number): string => s.slice(0, n)
  await putOpen({ id, title: trim(at.pack?.title ?? at.where.title, 300), company: trim(at.pack?.company ?? slugOf(id), 200), questions: rows.slice(0, 40).map((r) => trim(r.label, 2000)) })
  await chrome.tabs.create({ url: `${SITE}#/tracker?answers=${encodeURIComponent(id)}` })
}

async function keepAnswer(r: Row, always = false): Promise<void> {
  const { answers } = await load()
  for (const [k, a] of Object.entries(answers)) if (exactKey(a.question) === exactKey(r.label)) delete answers[k]
  await save({ answers: { ...answers, [exactKey(r.label)]: { question: r.label, answer: r.value, company: current?.pack?.company ?? slugOf(current?.where.key ?? ''), ...(always && { always }) } } })
  savedNow.add(r.id)
  render()
}

function line(r: Row, at: Filled): HTMLElement {
  const go = el('button', { class: 'question', type: 'button', title: 'Show this question on the page', on: () => void run(at, 'show', r.id) },
    el('span', { class: 'label', text: r.label + (r.required ? ' *' : '') }),
    r.value ? el('span', { class: 'value', text: r.value }) : null,
    r.note ? el('span', { class: 'note', text: r.note }) : null)
  const mine = r.canSave && r.value !== '' && r.status === 'kept'
  const looksRight = (): void => { r.status = 'filled'; r.note = 'You checked this'; void run(at, 'mark', at.rows); render() }
  const action = r.status === 'check'
    ? el('span', { class: 'stack' }, el('button', { type: 'button', class: 'small', text: 'Looks right', on: looksRight }),
      r.reusable ? el('button', { type: 'button', class: 'small', text: 'Always right', title: 'Use this answer every time this same question is asked', on: () => void keepAnswer(r, true).then(looksRight) }) : null)
    : savedNow.has(r.id) ? el('span', { class: 'note', text: 'Saved' })
      : mine ? el('button', { type: 'button', class: 'small', text: 'Save answer', title: 'Use this answer next time', on: () => void keepAnswer(r) }) : null
  return el('li', {}, go, action)
}

function render(): void {
  const at = current
  const box = byId('result')
  box.replaceChildren()
  byId('footer').hidden = !at
  void askSent()
  if (!at) return
  const needed = at.rows.filter((r) => r.required)
  const done = needed.filter((r) => r.value || r.status === 'filled' || r.status === 'kept')
  const left = needed.length - done.length
  say(left ? `${done.length} of ${needed.length} required questions done. ${left} still ${left === 1 ? 'needs' : 'need'} you.`
    : `All ${needed.length} required questions have an answer.`)
  const written = at.rows.filter((r) => r.open && !r.value)
  if (written.length && (at.pack || at.where.key)) {
    box.append(el('button', { type: 'button', class: 'wide', text: `Write ${written.length === 1 ? 'the answer' : `${written.length} answers`} in JobScoop`, title: 'Write them there, or ask for a draft', on: () => void writeAnswers(at, written) }))
  }
  for (const g of GROUPS) {
    const rows = at.rows.filter((r) => g.has.includes(r.status))
    if (!rows.length) continue
    const d = el('details', { class: 'group' },
      el('summary', {}, el('span', { class: `dot ${g.dot}` }), el('span', { text: `${g.title} (${rows.length})` })),
      el('ul', {}, ...rows.map((r) => line(r, at))))
    d.open = opened.get(g.title) ?? (g.open || rows.some((r) => r.kind !== 'file' && r.status === 'kept' && r.canSave && r.note === 'You answered this'))
    d.addEventListener('toggle', () => opened.set(g.title, d.open))
    box.append(d)
  }
}

/** Follow what the user types, so a red question turns green and its answer can be saved. */
async function follow(): Promise<void> {
  const at = current
  if (!at) return watch()
  if ((await activeTab()) !== at.tabId) return
  const seen = await run<{ url: string; values: Record<string, string> }>(at, 'values').catch(() => null)
  if (!seen || current !== at) return
  // Some sites go to another job without loading a page: that is another form.
  if (!sameForm(seen.url, at.where, at.pack)) return reset()
  const { values } = seen
  let changed = false
  for (const r of at.rows) {
    const value = values[r.id]
    if (value === undefined || value === r.value || (r.kind === 'file' && value.includes(r.value) && !!r.value)) continue
    r.value = value
    // A personal question stays "yours", so its answer is never saved or copied.
    if (r.status !== 'yours') r.status = value ? 'kept' : r.required ? 'needs' : 'optional'
    r.note = !value ? (r.kind === 'file' ? 'No file is attached now' : '') : r.kind === 'file' ? 'You attached this' : 'You answered this'
    changed = true
  }
  if (!changed) return
  void run(at, 'mark', at.rows)
  await remember()
  render()
}

/** Nothing filled yet: go on after a login, or start by itself when the user chose that. */
async function watch(): Promise<void> {
  if (busy) return
  const tabId = await activeTab()
  if (tabId === undefined) return
  if (waiting && (Date.now() > waiting.until || waiting.tabId !== tabId)) {
    if (Date.now() > waiting.until) waiting = null
    return
  }
  const url = (await chrome.tabs.get(tabId).catch(() => null))?.url ?? ''
  if (!waiting && (!keyFromUrl(url) || tried.has(url) || !(await settings()).autoStart || !(await isReady()))) return
  if ((await formFrame(tabId).catch(() => null)) === null || busy || current) return
  tried.add(url)
  await fill()
}

function reset(): void {
  current = null
  opened.clear()
  render()
  void showJob()
  say(waiting ? 'Waiting for the application form. Log in yourself, then the helper goes on.' : 'Open a job’s application form, then press Fill.')
}

fillButton.addEventListener('click', () => void fill())
byId('settings').addEventListener('click', () => void chrome.runtime.openOptionsPage())
chrome.tabs.onActivated.addListener((t) => { if (current && t.tabId !== current.tabId) reset(); else if (!current) { void showJob(); void askSent() } })
chrome.tabs.onUpdated.addListener((id, info) => {
  if (info.status === 'loading' && id === current?.tabId) reset()
  else if (info.status === 'complete' && !current) void showJob()
})
chrome.storage.onChanged.addListener((changes) => {
  const id = current?.pack?.id ?? current?.where.key
  if (id && changes[approvedKey(id)]?.newValue) say('Your approved answers are here. Press Fill this form to add them.')
  if (current?.pack && changes[draftKey(current.pack.id)]?.newValue) void addDrafts()
  if (!current && Object.keys(changes).some((k) => k.startsWith('pack:'))) void showJob()
})
/** Drafts from JobScoop go straight into the empty boxes of the form that is open here. */
async function addDrafts(): Promise<void> {
  const at = current
  if (!at?.pack || busy) return
  const n = await useDrafts(at, at.pack, at.rows)
  if (!n || current !== at) return
  await remember()
  render()
  say(`AI wrote ${n} ${n === 1 ? 'answer' : 'answers'} on the form, marked yellow. Read ${n === 1 ? 'it' : 'them'} before you submit.`)
}
setInterval(() => void follow(), 1200)
reset()
