// Talks to the Apply Helper extension. Chrome delivers these messages only to the extension with
// our fixed id, and tells that extension which page they come from. Every reply is checked too.
import { HELPER_ID } from '../../../shared/helperId'
import { jobKey } from '../../../shared/job'
import { checkReply, recordKey, type Answered, type AppRecord, type Group, type JobPack, type OpenQuestions, type ProfileDetails, type Refused, type Replies, type Request } from '../../../shared/messages'

interface Runtime {
  sendMessage(id: string, message: unknown, reply: (r: unknown) => void): void
  lastError?: { message?: string }
}
const runtime = (): Runtime | undefined => (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime

export class HelperError extends Error {}

/** Send one message. Null when the helper is not installed in this browser. */
async function send<T extends Request['type']>(message: Extract<Request, { type: T }>): Promise<Replies[T] | null> {
  const rt = runtime()
  if (!rt?.sendMessage) return null
  const raw = await new Promise<unknown>((done) => {
    const late = setTimeout(() => done(undefined), 5000)
    try {
      rt.sendMessage(HELPER_ID, message, (r) => {
        clearTimeout(late)
        void rt.lastError // read it, or Chrome logs an error when the helper is not there
        done(r)
      })
    } catch {
      clearTimeout(late)
      done(undefined)
    }
  })
  if (raw === undefined) return null
  const r = checkReply<T>(message.type as T, raw)
  if (r.ok === false) throw new HelperError((r as Refused).error)
  return r as Replies[T]
}

export interface HelperInfo {
  version: string
  /** The user has filled in their details in the helper's settings. */
  ready: boolean
}
export async function findHelper(): Promise<HelperInfo | null> {
  const r = await send<'hello'>({ v: 1, type: 'hello' }).catch(() => null)
  return r && { version: r.version, ready: r.ready }
}

export const sendJob = async (job: JobPack): Promise<boolean> => (await send<'job'>({ v: 1, type: 'job', job })) !== null

/** Show these jobs in the helper's own window. It starts nothing. */
export const sendGroup = async (group: Group): Promise<boolean> => (await send<'group'>({ v: 1, type: 'group', group })) !== null

/** Applications the user marked in the helper. `keep` stores one; only then is it cleared there. */
export async function pullRecords(keep: (r: AppRecord) => Promise<void>): Promise<AppRecord[]> {
  const r = await send<'records'>({ v: 1, type: 'records' })
  if (!r?.records.length) return []
  const done: AppRecord[] = []
  for (const rec of r.records) {
    await keep(rec)
    done.push(rec)
  }
  await send<'gotRecords'>({ v: 1, type: 'gotRecords', keep: done.map(recordKey) })
  return done
}

export async function openQuestions(id: string): Promise<OpenQuestions | null> {
  return (await send<'questions'>({ v: 1, type: 'questions', id }))?.open ?? null
}
export const sendAnswers = async (id: string, answers: Answered[]): Promise<boolean> => (await send<'answers'>({ v: 1, type: 'answers', id, answers })) !== null

/** Drafts for boxes that are still empty on the open form. The user reads them there. */
export const sendDrafts = async (id: string, answers: Answered[]): Promise<boolean> => (await send<'drafts'>({ v: 1, type: 'drafts', id, answers })) !== null
/** The user's own details, for empty boxes in the helper's settings. */
export const sendDetails = async (details: ProfileDetails): Promise<boolean> => (await send<'profile'>({ v: 1, type: 'profile', details })) !== null

/** The helper writes ids in small letters; the feed may not. Use the feed's spelling. */
export function feedId(id: string, known: Iterable<string>): string {
  for (const k of known) if (jobKey(k) === jobKey(id)) return k
  return id
}
