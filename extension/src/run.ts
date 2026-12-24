/** The auto apply window. Turning it on, Start, Stop and Cancel exist only here (and Cancel on the
 *  form itself). The web app can put a group in front of the user, never start it. */
import { LIMITS } from './auto.ts'
import { runGroup } from './autorun.ts'
import { byId, el } from './dom.ts'
import { itemsOf, missingAddresses, needsPerson, type Item, type State } from './openform.ts'
import { confirmSent, followForms, reviewGroup } from './reviewrun.ts'
import { SITE } from './site.ts'
import { getGroup, getPack, saveSettings, settings } from './store.ts'
import type { AutoSettings } from './types.ts'

let stop = false
let cancel = false
let running = false
let finished = false
let items: Item[] = []
/** Chosen at the start of every run, and never remembered: looking yourself is always the first choice. */
let mode: 'review' | 'submit' = 'review'
/** Company addresses to ask Chrome for when Start is pressed. */
let ask: string[] = []
const say = (t: string): void => { byId('message').textContent = t }
const GROUPS: { title: string; has: State[] }[] = [
  { title: 'Ready for you', has: ['ready', 'open'] },
  { title: 'Needs you', has: ['needs', 'unclear'] },
  { title: 'Now', has: ['working'] },
  { title: 'Next', has: ['waiting', 'not started'] },
  { title: 'Sent', has: ['sent'] },
]

function line(i: Item): HTMLElement {
  const answers = i.answers.length
    ? el('details', {}, el('summary', { text: `Answers (${i.answers.length})` }),
      el('ul', {}, ...i.answers.map((a) => el('li', {}, el('span', { class: 'label', text: a.question }), el('span', { class: 'value', text: a.answer || 'Left empty' }))))) : null
  return el('li', {},
    el('span', { class: 'title', text: `${i.title} at ${i.company}` }),
    ...i.why.map((w) => el('span', { class: 'note', text: w })),
    i.resume ? el('span', { class: 'note', text: `Resume: ${i.resume}` }) : null,
    i.state === 'ready' || i.state === 'sent' || i.state === 'needs' || i.state === 'unclear' ? answers : null,
    i.tabId !== undefined && ['ready', 'open', 'needs', 'unclear'].includes(i.state)
      ? el('button', { type: 'button', class: 'small', text: 'Go to the form', on: () => void show(i.tabId!) }) : null,
    i.state === 'ready' ? el('button', { type: 'button', class: 'small', text: 'I submitted it', title: 'Save it to your Tracker', on: () => void confirmSent(i).then(draw).catch((e: unknown) => say(e instanceof Error ? e.message : String(e))) }) : null)
}
async function show(tabId: number): Promise<void> {
  const tab = await chrome.tabs.update(tabId, { active: true }).catch(() => null)
  if (tab) await chrome.windows.update(tab.windowId, { focused: true })
  else say('That tab was closed. Open the job again from JobScoop.')
}

function draw(): void {
  byId('lists').replaceChildren(...GROUPS.flatMap(({ title, has }) => {
    const some = items.filter((i) => has.includes(i.state))
    return some.length ? [el('section', {}, el('h2', { text: `${title} (${some.length})` }), el('ul', { class: 'jobs' }, ...some.map(line)))] : []
  }))
}

async function drawSettings(): Promise<void> {
  const { auto } = await settings()
  const submits = mode === 'submit'
  byId('mode').hidden = running || finished || !items.length
  byId('off').hidden = !submits || auto.on || running || finished
  byId('limits').hidden = !submits || !auto.on || running
  byId('start').hidden = (submits && !auto.on) || running || finished || !items.length
  byId('start').textContent = submits ? 'Start, and submit for me' : 'Start filling'
  byId('stop').hidden = !running
  for (const k of ['perDay', 'perCompany', 'minScore'] as const) byId<HTMLInputElement>(k).value = String(auto[k])
}
const change = async (part: Partial<AutoSettings>): Promise<void> => {
  await saveSettings({ auto: { ...(await settings()).auto, ...part } })
  await drawSettings()
}

async function start(): Promise<void> {
  if (running) return
  // What was chosen when Start was pressed, not after Chrome's question.
  const how = mode
  // First thing after the click, or Chrome will not show its question.
  if (ask.length && !(await chrome.permissions.request({ origins: ask }).catch(() => false))) return say(`Chrome needs your OK to open ${ask.map((o) => new URL(o.replace('*', '')).hostname).join(', ')}. Press Start again to allow it, or untick those jobs in JobScoop.`)
  ask = []
  if (how !== mode) return say('You changed who presses Submit. Press Start again.')
  const group = await getGroup()
  if (!group) return
  // One run at a time, also when this window is open twice.
  await navigator.locks.request('auto-apply', { ifAvailable: true }, async (lock) => {
    if (!lock) return say('Another auto apply window is already working.')
    running = true
    stop = false
    say('Working. You can keep watching, or press Stop at any time.')
    await drawSettings()
    try {
      if (how === 'review') await reviewGroup(group, items, draw, () => stop)
      else await runGroup(group, items, {
        show: () => { cancel = false; draw() }, // a Cancel is for one job only
        count: (left, item) => {
          byId('countdown').hidden = left === null
          byId('count').textContent = left === null ? '' : `Sending ${item.title} at ${item.company} in ${left} seconds`
        },
        stopped: () => stop,
        cancelled: () => cancel,
      })
    } finally {
      running = false
      finished = true
      await chrome.storage.local.remove('group')
      const n = (s: State[]): number => items.filter((i) => s.includes(i.state)).length
      if (how === 'review') say(`${n(['ready'])} ${n(['ready']) === 1 ? 'form is' : 'forms are'} filled and open${n(['open']) ? `, ${n(['open'])} waiting for you to open the form` : ''}${n(['needs']) ? `, ${n(['needs'])} could not be filled` : ''}${n(['not started']) ? `, ${n(['not started'])} not started` : ''}. Nothing was submitted. Keep this window open until you are done.`)
      else say(`Done. ${n(['sent'])} sent, ${n(['needs', 'unclear'])} ${n(['needs', 'unclear']) === 1 ? 'needs' : 'need'} you${n(['not started']) ? `, ${n(['not started'])} not started` : ''}. The sent ones are in your JobScoop Tracker.`)
      draw()
      await drawSettings()
    }
  })
}

for (const r of document.querySelectorAll<HTMLInputElement>('input[name="mode"]')) {
  r.addEventListener('change', () => {
    mode = r.value === 'submit' ? 'submit' : 'review'
    void drawSettings()
  })
}
let following = false
setInterval(() => {
  if (running || following || !items.some((i) => i.state === 'ready' || i.state === 'open')) return
  following = true
  void followForms(items).then((changed) => { if (changed) draw() }).finally(() => { following = false })
}, 1500)
byId<HTMLInputElement>('understood').addEventListener('change', (e) => { byId<HTMLButtonElement>('turnOn').disabled = !(e.target as HTMLInputElement).checked })
byId('turnOn').addEventListener('click', () => void change({ on: true }))
byId('turnOff').addEventListener('click', () => void change({ on: false }))
byId('start').addEventListener('click', () => void start())
byId('stop').addEventListener('click', () => { stop = true; say('Stopping…') })
byId('cancel').addEventListener('click', () => { cancel = true })
for (const k of ['perDay', 'perCompany', 'minScore'] as const) {
  byId<HTMLInputElement>(k).addEventListener('change', (e) => {
    const v = Number((e.target as HTMLInputElement).value)
    void change({ [k]: Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], Math.round(v) || LIMITS[k][0])) })
  })
}
// A new group from the web app replaces the list, unless a run is going on.
async function refresh(): Promise<void> {
  if (running) return
  const group = await getGroup()
  if (group) {
    mode = 'review'
    document.querySelector<HTMLInputElement>('input[name="mode"][value="review"]')!.checked = true
    items = await itemsOf(group)
    ask = await missingAddresses(await Promise.all(group.jobs.map((j) => getPack(j.id))))
    for (const i of items) if (needsPerson(i.id)) i.why = ['This site always asks for letters from a picture, so you press Submit on it']
    finished = false
    say(`${items.length} ${items.length === 1 ? 'job' : 'jobs'} from JobScoop. Nothing is sent until you press Start.`)
  } else if (!finished) say(`No jobs yet. Tick some in JobScoop: ${SITE}#/group`)
  draw()
  await drawSettings()
}
chrome.storage.onChanged.addListener((c) => { if (c.group?.newValue) void refresh() })
void refresh()
