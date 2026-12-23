/** Runs in the page only after the user clicks the extension there. The side panel calls these
 *  functions; the page itself cannot reach them. */
import { fillForm, find, read } from './fill.ts'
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
    const colour = r && (r.status !== 'yours' || r.required) ? COLOURS[r.status] : undefined
    q.box.style.boxShadow = colour ? `-6px 0 0 -2px ${colour}` : ''
  }
}

const helper = {
  hasForm: (): boolean => !!findForm(document),

  async fill(store: Store): Promise<Row[] | null> {
    const rows = await fillForm(document, store)
    if (rows) mark(rows)
    return rows
  },

  /** What each question holds now, so the panel can follow what the user types. */
  values(): Record<string, string> {
    const form = findForm(document)
    return form ? Object.fromEntries(scan(form).map((q) => [q.id, read(q)])) : {}
  },

  mark,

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
