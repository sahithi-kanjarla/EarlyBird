// Application tracker (PRD Phase 8): saved -> applied -> screening -> interview -> offer /
// rejected. Kept in this browser. Each item keeps a copy of the job's title, company and
// link, so it stays after the job leaves the feed.
import { checkSaved, type Saved } from './vault'
import { useCallback, useEffect, useState } from 'react'

export const STAGES = ['saved', 'applied', 'screening', 'interview', 'offer', 'rejected'] as const
export type Stage = (typeof STAGES)[number]
export const STAGE_LABEL: Record<Stage, string> = {
  saved: 'Saved',
  applied: 'Applied',
  screening: 'Screening',
  interview: 'Interview',
  offer: 'Offer',
  rejected: 'Rejected',
}

export interface Tracked {
  id: string
  title: string
  company: string
  apply_url: string
  location?: string
  stage: Stage
  added_at: string
  updated_at: string
  applied_at?: string
  followed_up_at?: string
  note?: string
  /** Next steps ticked off, as "stage:step number". */
  done?: string[]
  /** Hiring emails about this application (Phase 9), oldest first. */
  history?: { stage: string; at: string; link: string; subject: string }[]
}

export interface TrackerData {
  items: Record<string, Tracked>
  followUpDays: number
  /** Gmail events that need a person to decide (see inbox.ts). */
  inbox?: Pending[]
  /** Gmail event ids already handled. */
  seenMail?: string[]
}

export interface MailEvent {
  id: string
  stage: 'applied' | 'screening' | 'assessment' | 'interview' | 'rejected' | 'offer'
  company: string
  role: string
  at: string
  link: string
  subject: string
  confidence: 'high' | 'low'
}

export interface Pending {
  event: MailEvent
  why: 'unclear' | 'several' | 'not tracked'
  matches: string[]
}

export interface JobSnapshot {
  id: string
  title: string
  company: string
  apply_url: string
  location?: string
}

/** What to do next at each stage. Short on purpose. */
export const NEXT_STEPS: Record<Stage, string[]> = {
  saved: ['Tailor your resume', 'Look for someone on the team to write to'],
  applied: ['Send a short note to the founder or hiring manager', 'Follow up if you hear nothing'],
  screening: ['Read what the company does and its latest news', 'Prepare a one-minute introduction', 'Have your pay range ready'],
  interview: ['Practise explaining two projects', 'Go over the skills the job names', 'Prepare three questions for them', 'Send a thank-you note after'],
  offer: ['Ask for the offer in writing', 'Check pay, notice period and any bond', 'Reply by the date they gave'],
  rejected: ['Ask politely for feedback', 'Note what to do better next time'],
}

const KEY = 'jobscoop:tracker'
const PENDING = 'jobscoop:pending-apply'
export const DEFAULT_FOLLOW_UP_DAYS = 7
const DAY = 86_400_000

export const emptyTracker = (): TrackerData => ({
  items: {},
  followUpDays: DEFAULT_FOLLOW_UP_DAYS,
})

export function readTracker(): TrackerData {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return d?.items ? { ...emptyTracker(), ...d } : emptyTracker()
  } catch {
    return emptyTracker()
  }
}

/** Add saved jobs that aren't tracked yet; drop "saved" items the user un-saved.
 *  Items past "saved" stay even if un-saved (they are applications now). */
export function syncSaved(t: TrackerData, saved: Set<string>, snapshots: Map<string, JobSnapshot>, now: Date): TrackerData {
  const items = { ...t.items }
  let changed = false
  for (const id of saved) {
    const s = snapshots.get(id)
    if (!items[id] && s) {
      items[id] = {
        ...s,
        stage: 'saved',
        added_at: now.toISOString(),
        updated_at: now.toISOString(),
      }
      changed = true
    }
  }
  for (const [id, it] of Object.entries(items)) {
    if (it.stage === 'saved' && !saved.has(id)) {
      delete items[id]
      changed = true
    }
  }
  return changed ? { ...t, items } : t
}

export function move(t: TrackerData, id: string, stage: Stage, now: Date, snapshot?: JobSnapshot): TrackerData {
  const at = now.toISOString()
  const old = t.items[id] ?? (snapshot ? { ...snapshot, stage: 'saved' as Stage, added_at: at, updated_at: at } : null)
  if (!old) return t
  const applied_at = old.applied_at ?? (stage !== 'saved' ? at : undefined)
  return {
    ...t,
    items: { ...t.items, [id]: { ...old, stage, updated_at: at, applied_at } },
  }
}

/** Take a job off the tracker, with its note and history. */
export function remove(t: TrackerData, id: string): TrackerData {
  const items = { ...t.items }
  delete items[id]
  return { ...t, items }
}

export function setNote(t: TrackerData, id: string, note: string): TrackerData {
  const it = t.items[id]
  return it ? { ...t, items: { ...t.items, [id]: { ...it, note } } } : t
}

export function toggleStep(t: TrackerData, id: string, step: number): TrackerData {
  const it = t.items[id]
  if (!it) return t
  const key = `${it.stage}:${step}`
  const done = it.done?.includes(key) ? it.done.filter((x) => x !== key) : [...(it.done ?? []), key]
  return { ...t, items: { ...t.items, [id]: { ...it, done } } }
}

/** Applications sent, how many in the last 7 days, and how many got past "applied".
 *  A rejection counts as an answer. */
export function progress(t: TrackerData, now: Date): { sent: number; week: number; answered: number } {
  const sent = Object.values(t.items).filter((it) => it.applied_at)
  return {
    sent: sent.length,
    week: sent.filter((it) => now.getTime() - new Date(it.applied_at!).getTime() < 7 * DAY).length,
    answered: sent.filter((it) => it.stage !== 'applied' && it.stage !== 'saved').length,
  }
}

export function markFollowedUp(t: TrackerData, id: string, now: Date): TrackerData {
  const it = t.items[id]
  return it
    ? {
        ...t,
        items: {
          ...t.items,
          [id]: { ...it, followed_up_at: now.toISOString() },
        },
      }
    : t
}

/** Applied, with no change and no follow-up for `followUpDays` days. */
export function followUpsDue(t: TrackerData, now: Date): Tracked[] {
  const wait = t.followUpDays * DAY
  return Object.values(t.items)
    .filter((it) => it.stage === 'applied')
    .filter((it) => now.getTime() - new Date(it.followed_up_at ?? it.updated_at).getTime() >= wait)
    .sort((a, b) => a.updated_at.localeCompare(b.updated_at))
}

export function daysSince(iso: string | undefined, now: Date): number | null {
  return iso ? Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / DAY)) : null // the page clock can lag a click
}

/** A short follow-up email. Only facts we hold: the role, company and date applied. */
export function followUpDraft(it: Tracked, name: string): string {
  const when = it.applied_at
    ? new Date(it.applied_at).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'long',
      })
    : '[date]'
  return [
    `Subject: Following up on my application: ${it.title}`,
    '',
    'Hi [name],',
    '',
    `I applied for the ${it.title} role at ${it.company} on ${when} and wanted to check in. I'm still very interested and would be glad to share anything that helps.`,
    '',
    'Thanks for your time,',
    name || '[your name]',
  ].join('\n')
}

export function byStage(t: TrackerData): Record<Stage, Tracked[]> {
  const out = Object.fromEntries(STAGES.map((s) => [s, [] as Tracked[]])) as Record<Stage, Tracked[]>
  for (const it of Object.values(t.items)) out[it.stage].push(it)
  for (const s of STAGES) out[s].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  return out
}

/** The Tracker and what was sent for each job. Never holds an AI key or the profile. */
export function exportTracker(t: TrackerData, applications: Saved[] = []): string {
  return JSON.stringify({ jobscoop_tracker: 1, ...t, applications }, null, 1)
}

export function importTracker(text: string): TrackerData & { applications: Saved[] } {
  const d = JSON.parse(text)
  if (!d || typeof d.items !== 'object') throw new Error('Not a JobScoop tracker file.')
  for (const it of Object.values(d.items) as Tracked[]) {
    if (!it.id || !it.title || !STAGES.includes(it.stage)) throw new Error('The file has an item without an id, title or valid stage.')
  }
  return {
    items: d.items,
    followUpDays: Number(d.followUpDays) || DEFAULT_FOLLOW_UP_DAYS,
    inbox: d.inbox ?? [],
    seenMail: d.seenMail ?? [],
    applications: Array.isArray(d.applications) ? d.applications.map(checkSaved) : [],
  }
}

// ---- "Did you apply?" after clicking Apply ----

export function rememberApplyClick(s: JobSnapshot, now: Date) {
  sessionStorage.setItem(PENDING, JSON.stringify({ ...s, at: now.toISOString() }))
}

/** The job to ask about, once. `only`: take it only when it is this job. */
export function takePendingApply(now: Date, minSeconds = 5, only?: string): JobSnapshot | null {
  const raw = sessionStorage.getItem(PENDING)
  if (!raw) return null
  const p = JSON.parse(raw)
  if (only && p.id !== only) return null
  if (now.getTime() - new Date(p.at).getTime() < minSeconds * 1000) return null // still on the click
  sessionStorage.removeItem(PENDING)
  return p
}

export interface TrackerStore {
  data: TrackerData
  update: (fn: (t: TrackerData) => TrackerData) => void
}

export function useTracker(): TrackerStore {
  const [data, setData] = useState(readTracker)
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(data)), [data])
  const update = useCallback((fn: (t: TrackerData) => TrackerData) => setData(fn), [])
  return { data, update }
}
