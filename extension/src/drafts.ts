import type { JobPack } from '../../shared/messages.ts'
import { run } from './page.ts'
import { slugOf } from './record.ts'
import { exactKey } from './scan.ts'
import { dropOpen, putOpen, takeDrafts } from './store.ts'
import type { Row } from './types.ts'

/** Written questions: the web app reads which ones are open, drafts them with the user's own AI,
 *  and sends the drafts back. They go into empty boxes of a form that is open in front of the
 *  user, marked yellow. "Submit for me" never uses them. */

interface Place { tabId: number; frameId: number }
const trim = (s: string, n: number): string => s.slice(0, n)

/** Say which written questions of this form are still empty. Returns how many. */
export async function askForDrafts(id: string, job: { title: string; company: string }, rows: Row[]): Promise<number> {
  const empty = rows.filter((r) => r.open && !r.value)
  if (!empty.length) await dropOpen(id)
  else await putOpen({ id, title: trim(job.title, 300), company: trim(job.company || slugOf(id), 200), questions: empty.slice(0, 40).map((r) => trim(r.label, 2000)) })
  return empty.length
}

/** Put the drafts that came in on the form. Changes `rows`; returns how many boxes were filled. */
export async function useDrafts(at: Place, pack: JobPack, rows: Row[]): Promise<number> {
  const drafts = await takeDrafts(pack.id)
  const list = rows.flatMap((r) => {
    const d = r.open && !r.value && drafts.find((x) => exactKey(x.question) === exactKey(trim(r.label, 2000)))
    return d ? [{ id: r.id, answer: d.answer }] : []
  })
  if (!list.length) return 0
  const done = (await run<{ id: string; value: string }[]>(at, 'drafts', { job: { id: pack.id, applyUrl: pack.applyUrl }, list }).catch(() => null)) ?? []
  for (const d of done) {
    const r = rows.find((x) => x.id === d.id)
    if (r) Object.assign(r, { value: d.value, status: 'check', note: 'Written by AI from your profile. Read it and make it yours' })
  }
  await askForDrafts(pack.id, pack, rows)
  if (done.length) await run(at, 'mark', rows).catch(() => null)
  return done.length
}
