// The written questions of the forms that are open now. The Apply Helper says which boxes are
// empty, this page drafts them with the user's own AI, and the helper writes them on the form
// for the user to read. The AI key never leaves this page.
import { loadBank, loadSettings } from './byok'
import { draftAnswer, fitForForm } from './drafts'
import { HelperError, openQuestions, sendDrafts } from './helper'
import { readPosting } from './postings'
import { getSaved } from './vault'

const KEY = 'jobscoop:open-forms'
const HOURS = 3
type Watched = Record<string, number>

function read(): Watched {
  try {
    const all = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Watched
    return Object.fromEntries(Object.entries(all).filter(([, until]) => until > Date.now()))
  } catch {
    return {}
  }
}
/** This job's form is being opened: look out for its written questions for a while. */
export function watchForm(id: string) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: Date.now() + HOURS * 3_600_000 }))
  } catch {
    // No storage in this browser: the form still opens, and answers can be written in the Tracker.
  }
}
export const watchedForms = (): string[] => Object.keys(read())

export interface DraftState {
  kind: 'writing' | 'done' | 'setup' | 'you' | 'error'
  id: string
  company: string
  count: number
  error?: string
}

/** Look at one form once. `tried` holds the questions already asked to the AI. */
export async function draftForm(id: string, tried: Set<string>, show: (s: DraftState) => void, fetcher: typeof fetch = fetch): Promise<void> {
  const open = await openQuestions(id).catch(() => null)
  const key = (q: string) => `${id}\n${q}`
  const ask = open?.questions.filter((q) => !tried.has(key(q))) ?? []
  if (!open || !ask.length) return
  const say = (kind: DraftState['kind'], count: number, error?: string) => show({ kind, id, company: open.company, count, error })
  const bank = loadBank()
  const settings = loadSettings()
  if (!bank || !settings) return say('setup', ask.length)
  say('writing', ask.length)
  const kept = (await getSaved(id))?.description
  const posting = kept ? null : await readPosting(id)
  const job = { title: open.title, company: open.company, text: kept || (posting?.state === 'open' ? posting.text : '') }
  const ready: { question: string; answer: string }[] = []
  let problem = ''
  for (const question of ask) {
    tried.add(key(question))
    try {
      const d = await draftAnswer(question, job, bank, settings, fetcher)
      if (fitForForm(d)) ready.push({ question, answer: d.text })
    } catch (e) {
      problem = (e as Error).message
      break // a wrong key or a used-up limit will not get better with the next question
    }
  }
  try {
    if (ready.length && !(await sendDrafts(id, ready))) throw new HelperError('The Apply Helper did not answer.')
  } catch {
    return say('error', 0, 'Your Apply Helper is an older version. Update it to get answers written on the form.')
  }
  if (problem) say('error', ready.length, problem)
  else if (ready.length < ask.length) say('you', ask.length - ready.length)
  else say('done', ready.length)
}
