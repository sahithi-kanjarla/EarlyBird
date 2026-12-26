import { jobKey } from '../../shared/job.ts'
import type { Group } from '../../shared/messages.ts'
import { askForDrafts, useDrafts } from './drafts.ts'
import { fillTab, openAndFill, type Filled, type Item, type Opened } from './openform.ts'
import { formFrame, run } from './page.ts'
import { sameForm, sentFrom, toRecord, type Sent } from './record.ts'
import { addRecord, applied, getPack } from './store.ts'
import type { Row } from './types.ts'

/** "I'll review and submit": fills every ticked form and leaves it open. This file and everything
 *  it uses have no way to press Submit (tests/review-mode.test.ts checks what gets built). */

const forms = new Map<string, Filled & { gone?: true; missed?: number }>()
/** The side panel keeps the same note for a tab, so the user can also confirm there. */
const keep = (tabId: number, s: Sent): Promise<void> => chrome.storage.session.set({ [`sent:${tabId}`]: s })

const left = (rows: Row[]): string[] => {
  const n = rows.filter((r) => (r.status === 'needs' && r.required) || (r.status === 'yours' && r.required && !r.value)).length
  const check = rows.filter((r) => r.status === 'check').length
  return [
    n ? `${n} ${n === 1 ? 'question needs' : 'questions need'} your answer (red on the page)` : 'Every required question has an answer',
    ...(check ? [`${check} to check (yellow on the page)`] : []),
    'Read it, then press Submit on the page yourself',
  ]
}

async function took(item: Item, opened: Opened): Promise<void> {
  if (!('form' in opened)) {
    Object.assign(item, { state: opened.stopped ? 'not started' : opened.later ? 'open' : 'needs', why: [opened.why] })
    return
  }
  forms.set(item.id, opened.form)
  await askForDrafts(item.id, opened.form.pack, opened.form.rows)
  Object.assign(item, { state: 'ready', why: left(opened.form.rows), answers: opened.form.sent.answers })
  await keep(opened.form.at.tabId, opened.form.sent)
}

export async function reviewGroup(group: Group, items: Item[], show: () => void, stopped: () => boolean): Promise<void> {
  const done = await applied()
  for (const item of items) {
    const pack = await getPack(item.id)
    const before = done.find((a) => jobKey(a.id) === jobKey(item.id))
    if (stopped()) Object.assign(item, { state: 'not started', why: ['You pressed Stop'] })
    else if (!pack || !group.jobs.some((j) => jobKey(j.id) === jobKey(item.id))) Object.assign(item, { state: 'needs', why: ['There is no resume for this job. Make one in JobScoop'] })
    else if (before) Object.assign(item, { state: 'needs', why: [before.state === 'sent' ? 'You already applied to this job' : 'It may already have been sent. Check your email first'] })
    else {
      Object.assign(item, { state: 'working', why: ['Filling the form'] })
      show()
      await took(item, await openAndFill(item, pack, stopped).catch((e: unknown) => ({ why: `Something went wrong: ${e instanceof Error ? e.message : String(e)}` })))
    }
    show()
  }
}

/** Follow the open forms: take the user's own changes into the record, and fill a form that came
 *  after a login or an apply button. Returns whether something changed. */
export async function followForms(items: Item[]): Promise<boolean> {
  let changed = false
  for (const item of items) {
    if (item.tabId === undefined) continue
    if (item.state === 'open') {
      const pack = await getPack(item.id)
      const frame = await formFrame(item.tabId).catch(() => null)
      if (frame === null || !pack) continue
      await took(item, await fillTab(item.tabId, frame, pack).catch(() => ({ why: 'The form could not be filled. Use the side panel on its tab' })))
      changed = true
    } else if (item.state === 'ready') {
      const f = forms.get(item.id)
      if (!f || f.gone) continue
      const seen = await run<{ url: string; values: Record<string, string> }>(f.at, 'values').catch(() => null)
      if (!seen) continue
      const { values } = seen
      // The form is gone for good (a site may redraw it for a moment), or the tab shows something
      // else: what was last seen is what was sent.
      const here = f.rows.some((r) => r.id in values)
      f.missed = here ? 0 : (f.missed ?? 0) + 1
      if (!sameForm(seen.url, f.where, f.pack) || f.missed >= 3) f.gone = true
      if (f.gone || !here) continue
      let moved = (await useDrafts(f.at, f.pack, f.rows)) > 0
      const fresh = new Set(moved ? f.rows.filter((r) => r.status === 'check').map((r) => r.id) : [])
      for (const r of f.rows) {
        const now = values[r.id]
        if (now === undefined || now === r.value || fresh.has(r.id)) continue
        r.value = now
        if (r.status !== 'yours') r.status = now ? 'kept' : r.required ? 'needs' : 'optional'
        moved = true
      }
      const sent = moved && sentFrom(f.where, f.pack, null, f.rows)
      if (!sent) continue
      f.sent = sent
      Object.assign(item, { why: left(f.rows), answers: sent.answers })
      await run(f.at, 'mark', f.rows).catch(() => null)
      await keep(f.at.tabId, sent)
      changed = true
    }
  }
  return changed
}

/** The user says they pressed Submit and it was accepted. */
export async function confirmSent(item: Item): Promise<void> {
  const f = forms.get(item.id)
  if (!f) throw new Error('The form is not open any more. Mark it as applied in your JobScoop Tracker.')
  await addRecord(toRecord(f.sent, new Date()))
  await chrome.storage.session.remove(`sent:${f.at.tabId}`)
  forms.delete(item.id)
  Object.assign(item, { state: 'sent', why: ['You submitted this one'] })
}
