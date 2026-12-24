import { questionKey } from './scan.ts'
import { DETAIL_KEYS, type Details, type SavedAnswers } from './types.ts'

/** Reads a file made by "Download a copy". Only known boxes and plain text are taken. */
export function fromCopy(text: string): { details: Partial<Details>; answers: SavedAnswers } {
  const d = JSON.parse(text) as { details?: Record<string, unknown>; answers?: Record<string, Record<string, unknown>> } | null
  if (!d || typeof d !== 'object' || !d.details || typeof d.details !== 'object') throw new Error('this is not a copy made by the Apply Helper')
  const details: Partial<Details> = {}
  for (const k of DETAIL_KEYS) {
    const v = d.details[k]
    if (typeof v === 'string' && v && v.length < 2000) details[k] = v
  }
  const answers: SavedAnswers = {}
  for (const a of Object.values(d.answers ?? {}).slice(0, 2000)) {
    if (typeof a?.question !== 'string' || typeof a.answer !== 'string' || !questionKey(a.question)) continue
    answers[questionKey(a.question)] = { question: a.question, answer: a.answer, ...(typeof a.company === 'string' && { company: a.company }), ...(a.always === true && { always: true }) }
  }
  return { details, answers }
}
