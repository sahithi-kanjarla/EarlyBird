import { answerFor } from './match.ts'
import { write } from './fill.ts'
import { clean, findForm, questionKey, scanInputs } from './scan.ts'
import type { Store } from './types.ts'

const WORDS = /\b(sign ?in|log ?in|sign ?up|create (an |your )?(account|profile)|register|new account)\b/i

/** The part of the page that asks the user to log in or make an account, if there is one.
 *  It only looks at whether a password box is there, never at what is in it. */
export function findAccount(doc: Document): HTMLElement | null {
  if (findForm(doc)) return null
  const visible = (e: HTMLElement): boolean => !e.checkVisibility || e.checkVisibility()
  const password = [...doc.querySelectorAll<HTMLElement>('input[type="password"]')].find(visible)
  if (password) return password.closest('form') ?? password.parentElement?.parentElement ?? doc.body
  return [...doc.forms].find((f) =>
    visible(f) && !!f.querySelector('input[type="email"], input[name*="email" i], input[id*="email" i]') &&
    (WORDS.test(clean([...f.querySelectorAll('button, input[type="submit"], h1, h2')].map((b) => b.textContent || (b as HTMLInputElement).value).join(' '))) ||
      WORDS.test(clean(doc.querySelector('h1')?.textContent)))) ?? null
}

/** Fill only name, email and phone. No button is pressed, no box is ticked; the password, the
 *  email code and the terms are the user's. Returns what was filled, or null without such a page. */
export async function fillAccount(doc: Document, store: Store): Promise<string[] | null> {
  const box = findAccount(doc)
  if (!box) return null
  const { details } = store
  const mine = new Set([details.firstName, details.lastName, `${details.firstName} ${details.lastName}`.trim(), details.email, details.phone].filter(Boolean))
  const done: string[] = []
  for (const q of scanInputs(box)) {
    const el = q.controls[0] as HTMLInputElement
    if (q.kind !== 'text' || el.value) continue
    const a = answerFor(q, { details, answers: {} }, { resume: false })
    if (a.do === 'fill' && a.sure && mine.has(a.value) && !/\buser ?name\b/.test(questionKey(q.label)) && (await write(q, a.value))) done.push(q.label)
  }
  return done
}
