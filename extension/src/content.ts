/** Runs in the page only after the user clicks the extension there. The side panel calls these
 *  functions; the page itself cannot reach them. */
import { isPageOf, keyFromUrl } from '../../shared/job.ts'
import { fillAccount, findAccount } from './account.ts'
import { addDrafts, fillForm, find, read } from './fill.ts'
import { findForm, scan } from './scan.ts'
import type { Row, Status, Store } from './types.ts'

const COLOURS: Partial<Record<Status, string>> = {
  filled: '#16a34a', kept: '#16a34a', check: '#eab308', needs: '#dc2626', yours: '#dc2626',
}

function mark(rows: Row[]): void {
  const form = findForm(document)
  if (!form) return
  const byId = new Map(rows.map((r) => [r.id, r]))
  for (const q of scan(form)) {
    const r = byId.get(q.id)
    const colour = r && (r.status !== 'yours' || r.required) ? COLOURS[r.status === 'yours' && r.value ? 'kept' : r.status] : undefined
    q.box.style.boxShadow = colour ? `-6px 0 0 -2px ${colour}` : ''
  }
}

const helper = {
  hasForm: (): boolean => !!findForm(document),

  /** Where this page or frame is, and which job its address names. */
  where: (): { url: string; key: string | null; title: string } => ({ url: location.href, key: keyFromUrl(location.href), title: document.title }),

  wantsLogin: (): boolean => !!findAccount(document),

  /** A login or sign-up page: name, email and phone only. */
  account: (store: Store): Promise<string[] | null> => fillAccount(document, store),

  async fill(store: Store): Promise<Row[] | null> {
    // A resume made for one job is never attached on another job's page.
    const { job } = store
    const rows = await fillForm(document, store, () => !job || isPageOf(location.href, job))
    if (rows) mark(rows)
    return rows
  },

  /** What each question holds now, so the panel can follow what the user types. */
  values(): { url: string; values: Record<string, string> } {
    const form = findForm(document)
    // The address comes with it: the same questions on another job's form are another form.
    return { url: location.href, values: form ? Object.fromEntries(scan(form).map((q) => [q.id, read(q)])) : {} }
  },

  mark,

  /** Drafts from the web app, for this job's form only. */
  async drafts({ job, list }: { job: { id: string; applyUrl: string }; list: { id: string; answer: string }[] }): Promise<{ id: string; value: string }[]> {
    const form = findForm(document)
    return form && isPageOf(location.href, job) ? addDrafts(form, list) : []
  },

  show(id: string): void {
    const form = findForm(document)
    const q = form && find(form, id)
    if (!q) return
    q.box.scrollIntoView({ block: 'center', behavior: 'smooth' })
    q.controls[0].focus({ preventScroll: true })
  },
}
export type Helper = typeof helper
;(globalThis as { jobscoopHelper?: Helper }).jobscoopHelper ??= helper
