// Saving space: the resume FILE of an old application is removed 30 days after a rejection, or
// after 6 months without a reply. Every word stays: job, link, description, answers, letter and
// the text of the resume. The user is told at least a week before, and can keep any file for good.
import { allSaved, putSaved, type Saved } from './vault'
import type { Tracked, TrackerData } from './tracker'

const DAY = 86_400_000
export const AFTER_REJECTION = 30
export const NO_REPLY = 183
export const NOTICE = 7

/** When this file may go; null when it stays. */
export function removalDate(a: Saved, t: Tracked | undefined): Date | null {
  if (!a.resume || a.keepFile || a.state !== 'sent' || !t) return null
  if (t.stage === 'rejected') return new Date(Date.parse(t.updated_at) + AFTER_REJECTION * DAY)
  // Any other stage means they answered.
  if (t.stage !== 'applied') return null
  const last = Math.max(Date.parse(a.appliedAt), Date.parse(t.applied_at ?? '') || 0, Date.parse(t.updated_at) || 0)
  return new Date(last + NO_REPLY * DAY)
}

export interface Tidied {
  /** Files that go within the next two weeks, or as soon as the week of notice is over. */
  soon: { id: string; title: string; company: string; on: Date }[]
  removed: number
}

/** Called when the user opens the Tracker, where the notice is shown. A file goes only when its
 *  date has passed and its notice has been there for a week. */
export async function tidyFiles(t: TrackerData, now: Date): Promise<Tidied> {
  const out: Tidied = { soon: [], removed: 0 }
  for (const a of await allSaved()) {
    const due = removalDate(a, t.items[a.id])
    if (!due || due.getTime() - now.getTime() > 14 * DAY) {
      if (a.noticeAt) await putSaved({ ...a, noticeAt: undefined })
      continue
    }
    const told = Date.parse(a.noticeAt ?? '')
    if (due <= now && now.getTime() - told >= NOTICE * DAY) {
      await putSaved({ ...a, resume: null, noticeAt: undefined, fileRemovedAt: now.toISOString(), updatedAt: now.toISOString() })
      out.removed++
      continue
    }
    if (!a.noticeAt) await putSaved({ ...a, noticeAt: now.toISOString() })
    out.soon.push({ id: a.id, title: a.title, company: a.company, on: new Date(Math.max(due.getTime(), (Number.isNaN(told) ? now.getTime() : told) + NOTICE * DAY)) })
  }
  return out
}

export async function keepFiles(ids: string[], now: Date): Promise<void> {
  for (const a of await allSaved()) if (ids.includes(a.id)) await putSaved({ ...a, keepFile: true, noticeAt: undefined, updatedAt: now.toISOString() })
}
