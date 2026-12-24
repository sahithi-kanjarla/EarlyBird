// Gmail tracking (PRD Phase 9): read events from the user's own Apps Script web app
// (gmail/JobScoop.gs) and apply them to the tracker. Clear events move cards forward;
// anything uncertain waits in "From your inbox" for the user.
import type { MailEvent, Pending, Stage, Tracked, TrackerData } from './tracker'

const KEY = 'jobscoop:gmail'
const RANK: Record<Stage, number> = { saved: 0, applied: 1, screening: 2, interview: 3, offer: 4, rejected: 5 }
export const MAIL_STAGE: Record<MailEvent['stage'], Stage> = {
  applied: 'applied',
  screening: 'screening',
  assessment: 'screening', // the tracker has no separate assessment column; the history says it
  interview: 'interview',
  rejected: 'rejected',
  offer: 'offer',
}
export const MAIL_LABEL: Record<MailEvent['stage'], string> = {
  applied: 'Application received',
  screening: 'Screening',
  assessment: 'Assessment',
  interview: 'Interview',
  rejected: 'Not moving forward',
  offer: 'Offer',
}

export interface GmailLink {
  url: string
  checked_at?: string
  scanned_at?: string
  version?: number // of the script
  error?: string
}

export const readLink = (): GmailLink | null => JSON.parse(localStorage.getItem(KEY) ?? 'null')
export const saveLink = (l: GmailLink | null) => (l ? localStorage.setItem(KEY, JSON.stringify(l)) : localStorage.removeItem(KEY))

/** "Acme Technologies Pvt. Ltd." -> "acme" */
export function normCompany(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(inc|llc|ltd|limited|pvt|private|corp|corporation|co|technologies|technology|tech|labs|hq|careers|india|software|solutions|the)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function sameCompany(a: string, b: string): boolean {
  const x = normCompany(a)
  const y = normCompany(b)
  if (!x || !y) return false
  return x === y || x.replace(/ /g, '') === y.replace(/ /g, '') || x.startsWith(y + ' ') || y.startsWith(x + ' ')
}

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9+#]+/g) ?? [])

/** Share of the email's role words found in the card's title. */
function roleOverlap(title: string, role: string): number {
  const a = words(title)
  const b = words(role)
  return b.size ? [...b].filter((w) => a.has(w)).length / b.size : 0
}

/** Tracker items this email could be about (narrowed by role when the email names one). */
export function candidates(t: TrackerData, e: MailEvent): Tracked[] {
  const byCompany = Object.values(t.items).filter((it) => sameCompany(it.company, e.company))
  if (byCompany.length < 2 || !e.role) return byCompany
  const scores = byCompany.map((it) => roleOverlap(it.title, e.role))
  const best = Math.max(...scores)
  return best >= 0.5 ? byCompany.filter((_, i) => scores[i] === best) : byCompany
}

/** Record the email on the card and move it forward (never back; rejected never overrides an offer). */
export function advance(it: Tracked, e: MailEvent): Tracked {
  const to = MAIL_STAGE[e.stage]
  const history = [...(it.history ?? []), { stage: e.stage, at: e.at, link: e.link, subject: e.subject }].sort((a, b) => a.at.localeCompare(b.at))
  let stage = it.stage
  if (to === 'rejected') stage = it.stage === 'offer' ? it.stage : 'rejected'
  else if (it.stage !== 'rejected' && RANK[to] > RANK[it.stage]) stage = to
  const updated_at = e.at > it.updated_at ? e.at : it.updated_at
  const applied_at = it.applied_at ?? (to !== 'saved' ? e.at : undefined)
  return { ...it, stage, history, updated_at, applied_at }
}

function newItem(e: MailEvent, stage: Stage): Tracked {
  return {
    id: `mail:${e.id}`,
    title: e.role || '[role not in the email]',
    company: e.company || '[company]',
    apply_url: e.link,
    stage,
    added_at: e.at,
    updated_at: e.at,
    applied_at: e.at,
    history: [{ stage: e.stage, at: e.at, link: e.link, subject: e.subject }],
  }
}

export interface Change {
  event: MailEvent
  itemId: string
  from: Stage | null
  to: Stage
}

/** Apply new events. Returns the new tracker data and what changed (for notifications). */
export function applyEvents(t: TrackerData, events: MailEvent[]): { data: TrackerData; changes: Change[] } {
  const seen = new Set(t.seenMail ?? [])
  const items = { ...t.items }
  const inbox: Pending[] = [...(t.inbox ?? [])]
  const changes: Change[] = []
  for (const e of [...events].sort((a, b) => a.at.localeCompare(b.at))) {
    if (seen.has(e.id)) continue
    seen.add(e.id)
    const cands = candidates({ ...t, items }, e)
    if (e.confidence !== 'high' || !e.company) {
      inbox.push({ event: e, why: 'unclear', matches: cands.map((c) => c.id) })
    } else if (cands.length === 1) {
      const before = cands[0]
      const after = advance(before, e)
      items[before.id] = after
      if (after.stage !== before.stage) changes.push({ event: e, itemId: before.id, from: before.stage, to: after.stage })
    } else if (cands.length > 1) {
      inbox.push({ event: e, why: 'several', matches: cands.map((c) => c.id) })
    } else if (e.stage === 'applied') {
      const it = newItem(e, 'applied')
      items[it.id] = it
      changes.push({ event: e, itemId: it.id, from: null, to: 'applied' })
    } else {
      inbox.push({ event: e, why: 'not tracked', matches: [] })
    }
  }
  return { data: { ...t, items, inbox, seenMail: [...seen].slice(-2000) }, changes }
}

/** The user's answer for a waiting email: apply it to a card, or make a new one. */
export function acceptPending(t: TrackerData, eventId: string, itemId: string | null): TrackerData {
  const p = (t.inbox ?? []).find((x) => x.event.id === eventId)
  if (!p) return t
  const inbox = (t.inbox ?? []).filter((x) => x !== p)
  const target = itemId ? t.items[itemId] : null
  const it = target ? advance(target, p.event) : newItem(p.event, MAIL_STAGE[p.event.stage])
  return { ...t, inbox, items: { ...t.items, [it.id]: it } }
}

export function ignorePending(t: TrackerData, eventId: string): TrackerData {
  return { ...t, inbox: (t.inbox ?? []).filter((x) => x.event.id !== eventId) }
}

// ---------------- reading the web app ----------------

interface Answer {
  version?: number
  events?: MailEvent[]
  /** Jobs from job alert emails (script version 2 and later), see mailJobs.ts. */
  alerts?: unknown
  scanned_at?: string
  error?: string
}

/** The script can also answer as code (JSONP). That code runs in gmail-bridge.html, in a frame that
 *  cannot see this page or its storage; only the data comes back. */
function viaBridge(url: string, timeoutMs = 20_000): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe')
    const done = () => {
      window.removeEventListener('message', onMessage)
      clearTimeout(timer)
      frame.remove()
    }
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return
      done()
      if (e.data?.answer && typeof e.data.answer === 'object') resolve(e.data.answer as Answer)
      else reject(new Error('Could not reach the Gmail script. Check the link.'))
    }
    const timer = setTimeout(() => (done(), reject(new Error('No answer from the Gmail script.'))), timeoutMs)
    window.addEventListener('message', onMessage)
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.hidden = true
    frame.src = `./gmail-bridge.html#${encodeURIComponent(url)}`
    document.body.appendChild(frame)
  })
}

export function checkLink(url: string): string | null {
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec\?token=\w{16,}$/.test(url.trim())) {
    return 'Paste the link that showLink printed: https://script.google.com/macros/s/…/exec?token=…'
  }
  return null
}

/** Fetch events: plain fetch first, the bridge if the browser blocks reading the answer. */
export async function fetchEvents(url: string): Promise<Answer & { events: MailEvent[] }> {
  let data: Answer
  try {
    const r = await fetch(url, { redirect: 'follow' })
    data = await r.json()
  } catch {
    data = await viaBridge(url)
  }
  if (data.error) throw new Error(`The Gmail script said: ${data.error}.`)
  return { ...data, events: data.events ?? [] }
}
