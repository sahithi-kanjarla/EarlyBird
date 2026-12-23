import type { Helper } from './content.ts'
import { byId, el } from './dom.ts'
import { questionKey } from './scan.ts'
import { load, save } from './store.ts'
import type { Row, Status } from './types.ts'

const GROUPS: { title: string; has: Status[]; dot: string; open: boolean }[] = [
  { title: 'Needs you', has: ['needs'], dot: 'red', open: true },
  { title: 'Please check', has: ['check'], dot: 'yellow', open: true },
  { title: 'Only you can answer', has: ['yours'], dot: 'grey', open: true },
  { title: 'Filled', has: ['filled', 'kept'], dot: 'green', open: false },
  { title: 'Optional, left empty', has: ['optional'], dot: 'none', open: false },
]
interface Filled { tabId: number; frameId: number; rows: Row[] }

let current: Filled | null = null
const opened = new Map<string, boolean>()
const savedNow = new Set<string>()
const message = byId('message')
const fillButton = byId<HTMLButtonElement>('fill')

const say = (text: string): void => { message.textContent = text }
// `?tab=` lets the browser tests open the panel as a page of its own.
const fixedTab = Number(new URLSearchParams(location.search).get('tab')) || undefined
const activeTab = async (): Promise<number | undefined> =>
  fixedTab ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id

/** Run one helper function in one frame of the page. */
async function run<T>(at: { tabId: number; frameId: number }, name: keyof Helper, arg?: unknown): Promise<T | null> {
  const [r] = await chrome.scripting.executeScript({
    target: { tabId: at.tabId, frameIds: [at.frameId] },
    func: (fn: string, a: unknown) =>
      (globalThis as unknown as { jobscoopHelper: Record<string, (x: unknown) => unknown> }).jobscoopHelper[fn](a),
    args: [name, arg ?? null],
  })
  return (r?.result as T | undefined) ?? null
}

/** The frame that holds the application form: some companies show it inside their own page. */
async function formFrame(tabId: number): Promise<number | null> {
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['content.js'] })
  const found = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => (globalThis as unknown as { jobscoopHelper?: Helper }).jobscoopHelper?.hasForm() ?? false,
  })
  return found.find((f) => f.result)?.frameId ?? null
}

async function fill(): Promise<void> {
  const tabId = await activeTab()
  if (tabId === undefined) return
  const store = await load()
  if (!store.details.email && !store.details.firstName) {
    say('First add your details and resume in Settings. It takes a few minutes, once.')
    return
  }
  fillButton.disabled = true
  say('Filling the form…')
  try {
    const frameId = await formFrame(tabId)
    if (frameId === null) {
      say('No application form found here. Open the job’s Apply page, wait for the form to show, then try again.')
      return
    }
    const rows = await run<Row[]>({ tabId, frameId }, 'fill', store)
    if (!rows) return say('The form went away while filling. Reload the page and try again.')
    current = { tabId, frameId, rows }
    savedNow.clear()
    render()
  } catch (e) {
    say(/cannot access|permission|must request/i.test(String(e))
      ? 'Click the JobScoop icon in the toolbar on this page first, then press Fill.'
      : `Something went wrong: ${e instanceof Error ? e.message : String(e)}`)
  } finally {
    fillButton.disabled = false
  }
}

async function keepAnswer(r: Row): Promise<void> {
  const { answers } = await load()
  await save({ answers: { ...answers, [questionKey(r.label)]: { question: r.label, answer: r.value } } })
  savedNow.add(r.id)
  render()
}

function line(r: Row, at: Filled): HTMLElement {
  const go = el('button', { class: 'question', type: 'button', title: 'Show this question on the page', on: () => void run(at, 'show', r.id) },
    el('span', { class: 'label', text: r.label + (r.required ? ' *' : '') }),
    r.value ? el('span', { class: 'value', text: r.value }) : null,
    r.note ? el('span', { class: 'note', text: r.note }) : null)
  const mine = r.canSave && r.value !== '' && r.status === 'kept'
  const action = r.status === 'check'
    ? el('button', { type: 'button', class: 'small', text: 'Looks right', on: () => { r.status = 'filled'; r.note = 'You checked this'; void run(at, 'mark', at.rows); render() } })
    : savedNow.has(r.id) ? el('span', { class: 'note', text: 'Saved' })
      : mine ? el('button', { type: 'button', class: 'small', text: 'Save answer', title: 'Use this answer next time', on: () => void keepAnswer(r) }) : null
  return el('li', {}, go, action)
}

function render(): void {
  const at = current
  const box = byId('result')
  box.replaceChildren()
  byId('footer').hidden = !at
  if (!at) return
  const needed = at.rows.filter((r) => r.required)
  const done = needed.filter((r) => r.value || r.status === 'filled' || r.status === 'kept')
  const left = needed.length - done.length
  say(left ? `${done.length} of ${needed.length} required questions done. ${left} still ${left === 1 ? 'needs' : 'need'} you.`
    : `All ${needed.length} required questions have an answer.`)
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
  if (!at || (await activeTab()) !== at.tabId) return
  const values = await run<Record<string, string>>(at, 'values').catch(() => null)
  if (!values || current !== at) return
  let changed = false
  for (const r of at.rows) {
    const value = values[r.id]
    if (value === undefined || value === r.value || r.kind === 'file') continue
    r.value = value
    r.status = value ? 'kept' : r.required ? 'needs' : 'optional'
    r.note = value ? 'You answered this' : ''
    changed = true
  }
  if (!changed) return
  void run(at, 'mark', at.rows)
  render()
}

function reset(): void {
  current = null
  opened.clear()
  render()
  say('Open a job’s application form, then press Fill.')
}

fillButton.addEventListener('click', () => void fill())
byId('settings').addEventListener('click', () => void chrome.runtime.openOptionsPage())
chrome.tabs.onActivated.addListener((t) => { if (current && t.tabId !== current.tabId) reset() })
chrome.tabs.onUpdated.addListener((id, info) => { if (info.status === 'loading' && id === current?.tabId) reset() })
setInterval(() => void follow(), 1200)
reset()
