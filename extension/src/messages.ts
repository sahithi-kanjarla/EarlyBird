import { jobKey } from '../../shared/job.ts'
import { checkRequest, isSite, type Reply } from '../../shared/messages.ts'
import { SITE } from './site.ts'
import { approve, clearRecords, getOpen, load, putPack, records } from './store.ts'

/** Who sent a message, as Chrome reports it. A page cannot fake these. */
export type From = Pick<chrome.runtime.MessageSender, 'id' | 'url' | 'origin' | 'frameId' | 'tab'>

/** Only the JobScoop page itself, in a tab of its own: no other site, folder, frame or extension. */
export const trusted = (s: From, site = SITE): boolean =>
  s.id === undefined && !!s.tab && s.frameId === 0 && isSite(s.url, site) && (s.origin === undefined || s.origin === new URL(site).origin)

/** Answers one message from the web app. It can give this helper a resume or approved answers for
 *  one job, and collect applications the user marked. It can not ask for the user's details or
 *  saved answers, fill a form, or change a setting. A collected application does hold what was on that form
 *  and the resume sent with it, until the web app has it. */
export async function answer(message: unknown, from: From): Promise<Reply> {
  if (!trusted(from)) return { ok: false, error: 'This page may not talk to the Apply Helper.' }
  try {
    const m = checkRequest(message)
    switch (m.type) {
      case 'hello': {
        const { details } = await load()
        return { ok: true, version: chrome.runtime.getManifest().version, ready: !!(details.email && details.firstName) }
      }
      case 'job':
        await putPack(m.job)
        return { ok: true }
      case 'records':
        return { ok: true, records: await records() }
      case 'gotRecords':
        await clearRecords(m.keep)
        return { ok: true }
      case 'questions':
        return { ok: true, open: await getOpen(m.id) }
      case 'answers': {
        // Only for questions this helper found on that job's form.
        const asked = (await getOpen(m.id))?.questions ?? []
        const known = m.answers.filter((a) => asked.includes(a.question) && a.answer.trim())
        if (known.length !== m.answers.length) return { ok: false, error: 'These are not the questions of this form.' }
        await approve(jobKey(m.id), known)
        return { ok: true }
      }
    }
  } catch (e) {
    return { ok: false, error: `Message refused: ${e instanceof Error ? e.message : 'not valid'}`.slice(0, 300) }
  }
}
