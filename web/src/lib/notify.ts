// Browser notifications for strong new matches while the site is open (PRD Phase 8).
// With the site closed, the Telegram alert from the hourly workflow covers it.
import { isFresh } from './fresh'
import type { Scored } from './rank'
import type { Job } from '../types'

const KEY = 'jobscoop:notify'
const SENT = 'jobscoop:notified'
export const DEFAULT_MIN_SCORE = 70

export interface NotifyPrefs {
  enabled: boolean
  minScore: number
}

export const readPrefs = (): NotifyPrefs => ({
  enabled: false,
  minScore: DEFAULT_MIN_SCORE,
  ...JSON.parse(localStorage.getItem(KEY) ?? '{}'),
})
export const savePrefs = (p: NotifyPrefs) => localStorage.setItem(KEY, JSON.stringify(p))
export const supported = () => typeof window !== 'undefined' && 'Notification' in window

export function strongNew(jobs: Job[], scored: Map<string, Scored>, now: Date, minScore: number, done: Set<string>): Job[] {
  return jobs.filter((j) => {
    const m = scored.get(j.id)?.match
    return !!m?.ok && m.score >= minScore && isFresh(j, 24, now) && !done.has(j.id)
  })
}

/** Show one notification for the new strong matches; remember them so each shows once. */
export function notifyNew(jobs: Job[], scored: Map<string, Scored>, now: Date, companyName: (j: Job) => string): number {
  const prefs = readPrefs()
  if (!prefs.enabled || !supported() || Notification.permission !== 'granted') return 0
  const done = new Set<string>(JSON.parse(localStorage.getItem(SENT) ?? '[]'))
  const fresh = strongNew(jobs, scored, now, prefs.minScore, done)
  if (!fresh.length) return 0
  const first = fresh[0]
  const n = new Notification(fresh.length === 1 ? 'New strong match' : `${fresh.length} new strong matches`, {
    body: fresh
      .slice(0, 3)
      .map((j) => `${j.title} · ${companyName(j)} · ${scored.get(j.id)?.match?.score}%`)
      .join('\n'),
    tag: 'jobscoop-matches',
  })
  n.onclick = () => {
    window.focus()
    window.location.hash = `#/jobs?q=${encodeURIComponent(first.title)}`
  }
  localStorage.setItem(SENT, JSON.stringify([...done, ...fresh.map((j) => j.id)].slice(-500)))
  return fresh.length
}

/** One notification for Gmail updates that matter (interview, offer, rejection). */
export function notifyMail(changes: { event: { company: string; stage: string }; to: string }[]): number {
  const prefs = readPrefs()
  if (!prefs.enabled || !supported() || Notification.permission !== 'granted') return 0
  const big = changes.filter((c) => ['interview', 'offer', 'rejected'].includes(c.to))
  if (!big.length) return 0
  const label = (to: string) => (to === 'rejected' ? 'not moving forward' : to)
  new Notification(big.length === 1 ? `${big[0].event.company}: ${label(big[0].to)}` : `${big.length} application updates`, {
    body: big
      .slice(0, 4)
      .map((c) => `${c.event.company}: ${label(c.to)}`)
      .join('\n'),
    tag: 'jobscoop-mail',
  })
  return big.length
}
