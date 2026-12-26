import { clean, questionKey } from './scan.ts'
import type { Details, Question } from './types.ts'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export interface MonthYear { month: number; year: number }

/** "Aug 2022", "August 2022", "08/2022" or "2022-08". Null when the month is not given. */
export function monthYear(s: string): MonthYear | null {
  const t = s.trim()
  const n = /^(\d{1,2})\s*[/-]\s*(\d{4})$/.exec(t) ?? /^(\d{4})\s*[/-]\s*(\d{1,2})$/.exec(t)
  if (n) {
    const [month, year] = n[1].length === 4 ? [Number(n[2]), Number(n[1])] : [Number(n[1]), Number(n[2])]
    return month >= 1 && month <= 12 ? { month, year } : null
  }
  const w = /^([a-z]{3,9})\.?,?\s+(\d{4})$/i.exec(t)
  const month = w ? MONTHS.findIndex((m) => m.toLowerCase().startsWith(w[1].toLowerCase())) + 1 : 0
  return w && month ? { month, year: Number(w[2]) } : null
}

export type EduAnswer = { value: string; also?: string[] } | { missing: 'eduStart' | 'eduEnd' }

const SECTION = '[class*="education" i], [id*="education" i], [data-field-path*="education" i], [data-field-identifier*="education" i]'

/** The answer to a start or end date of the user's education, or null when `q` is not one. "Start
 *  date" alone means a job, so the box must sit in an education part or say so itself. */
export function educationDate(q: Question, details: Details): EduAnswer | null {
  const el = q.controls[0] as HTMLInputElement | undefined
  const key = questionKey(q.label)
  // Greenhouse numbers its schools: start-month--0 is the first. The others are not ours to guess.
  const own = /^(start|end)-(month|year)--(\d+)$/.exec(el?.id ?? '')
  if (own && own[3] !== '0') return null
  const inside = !!own || !!el?.closest(SECTION)
  const named = /\b(graduat\w+|degree|college|university|education|course)\b/.test(key)
  const ends = own ? own[1] === 'end' : /\b(end|to|until|completion|graduat\w+)\b/.test(key)
  const starts = own ? own[1] === 'start' : /\b(start|from|joining|begin\w*)\b/.test(key)
  if (starts === ends || (!inside && !named)) return null
  const month = own ? own[2] === 'month' : /\bmonth\b/.test(key)
  const year = own ? own[2] === 'year' : /\byear\b/.test(key)
  if (!month && !year && !/\b(date|from|to|start|end)\b/.test(key)) return null
  if (!inside && !month && !/\bdate\b/.test(key)) return null // "Graduation year" has a rule of its own
  const which = starts ? 'eduStart' : 'eduEnd'
  const at = monthYear(details[which])
  if (!at) return year && !month && which === 'eduEnd' && details.gradYear ? { value: details.gradYear } : { missing: which }
  const name = MONTHS[at.month - 1]
  const two = String(at.month).padStart(2, '0')
  if (month && !year) return el?.type === 'number' ? { value: String(at.month) } : { value: name, also: [name.slice(0, 3), two, String(at.month)] }
  if (year && !month) return { value: String(at.year) }
  if (el?.type === 'month') return { value: `${at.year}-${two}` }
  // A full date needs a day, which nobody told us.
  if (el?.type === 'date' || /\bdd\b/i.test(clean(el?.placeholder))) return { missing: which }
  return /mm\s*[/-]\s*yyyy/i.test(el?.placeholder ?? '') ? { value: `${two}/${at.year}` } : { value: `${name} ${at.year}` }
}
