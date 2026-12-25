/** The only code that can press Submit. It is a file of its own, put into a page only by the
 *  auto apply window, for a job the user ticked, after every rule in auto.ts held. */
import { isPageOf } from '../../shared/job.ts'
import type { PageFacts } from './auto.ts'
import { read } from './fill.ts'
import { asksSecret, clean, exactKey, findForm, scan } from './scan.ts'

const shown = (e: HTMLElement): boolean => (e.checkVisibility ? e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : !e.hidden)

/** A captcha that asks for something. The small badge of an invisible one does not count. */
export function captchaAsks(doc: Document): boolean {
  // Keka and Zoho: letters in a picture, and a box for them.
  if ([...doc.querySelectorAll<HTMLElement>('input[name*="captcha" i], img[src*="captcha" i], rec-captcha-component')].some(shown)) return true
  const found = doc.querySelectorAll<HTMLElement>('iframe[src*="captcha" i], iframe[title*="captcha" i], iframe[src*="challenges.cloudflare.com"], .g-recaptcha, .h-captcha, .cf-turnstile')
  return [...found].some((e) => {
    if (e.closest('.grecaptcha-badge') || e.dataset.size === 'invisible' || !shown(e)) return false
    const r = e.getBoundingClientRect()
    return r.width >= 40 && r.height >= 40 && r.right > 0 && r.bottom + window.scrollY > 0
  })
}

const SUBMIT = /^(submit( (my |your |the )?application)?|send (my |your )?application|apply( now| for this job)?)$/i
export function submitButtons(form: HTMLElement): HTMLElement[] {
  const all = form.querySelectorAll<HTMLElement>('button, input[type="submit"]')
  return [...all].filter((b) => shown(b) && !(b as HTMLButtonElement).disabled && b.getAttribute('aria-disabled') !== 'true' &&
    (SUBMIT.test(clean(b.textContent || (b as HTMLInputElement).value)) || /^submit\b/i.test(clean(b.textContent))))
}

type Job = { id: string; applyUrl: string }
export function facts(job: Job, doc: Document = document, url = location.href): PageFacts {
  const form = findForm(doc)
  const real = form instanceof HTMLFormElement ? form : form?.querySelector('form')
  return {
    rightJob: isPageOf(url, job),
    captcha: captchaAsks(doc),
    secret: !!form && asksSecret(form),
    valid: !!form && (real ? real.checkValidity() : true),
    buttons: form ? submitButtons(form).length : 0,
  }
}

const SENT = /\b(thank(s| you)( so much| very much)? for (applying|your application|submitting)|application (has been |was |is )?(successfully )?(submitted|received|sent)|(successfully (submitted|applied)|we('ve| have) received your application))\b/i
const bodyText = (doc: Document): string => clean(doc.body?.innerText ?? doc.body?.textContent)
const errorsIn = (doc: Document): string[] => {
  const form = findForm(doc)
  if (!form) return []
  const spots = [...form.querySelectorAll<HTMLElement>('[role="alert"], .error, .error-message, .helper-text--error, [class*="error" i]')].filter(shown).map((e) => clean(e.textContent)).filter((t) => t && t.length < 300)
  return [...new Set([...spots, ...(form.querySelector('[aria-invalid="true"]') ? ['A field is marked as wrong'] : [])])]
}

export type Before = { said: boolean; errors: string[] }
export type Pressed = { pressed: true; before: Before } | { pressed: false; why: string }
export type Outcome = { state: 'sent' | 'rejected' | 'captcha' | 'waiting'; note: string }

let used = false
/** Looks once more and presses in the same step, so nothing can change in between. Never twice. */
export function press(a: { job: Job; resume: string; answers: Record<string, string> }, doc: Document = document, url = location.href): Pressed {
  if (used) return { pressed: false, why: 'Submit was already pressed on this page' }
  if (cancelled) return { pressed: false, why: 'You cancelled it' }
  const f = facts(a.job, doc, url)
  if (!f.rightJob) return { pressed: false, why: 'The page is not about this job any more' }
  if (f.captcha || f.secret) return { pressed: false, why: 'The page now asks for something only you can do' }
  const form = findForm(doc)
  if (!form || !f.valid || f.buttons !== 1) return { pressed: false, why: 'The form changed' }
  const now = scan(form)
  if (now.length !== Object.keys(a.answers).length || now.some((q) => a.answers[q.id] === undefined || exactKey(a.answers[q.id]) !== exactKey(read(q)))) {
    return { pressed: false, why: 'An answer changed after the check' }
  }
  if (!now.some((q) => q.kind === 'file' && read(q).includes(a.resume))) return { pressed: false, why: 'The resume is no longer on the form' }
  used = true
  const before: Before = { said: SENT.test(bodyText(doc)), errors: errorsIn(doc) }
  submitButtons(form)[0].click()
  return { pressed: true, before }
}

/** Reads what happened. Only a clear sign counts as sent: the form is gone and the page says so. */
export function outcome(before: Before, doc: Document = document): Outcome {
  if (captchaAsks(doc)) return { state: 'captcha', note: 'It asked you to prove you are a person' }
  const form = findForm(doc)
  // "We have your application, now enter the code we sent" is not finished.
  if (!form && asksSecret(doc)) return { state: 'captcha', note: 'It asks for a password or a code' }
  const said = SENT.exec(bodyText(doc))
  if (!form && said && !before.said) return { state: 'sent', note: said[0] }
  const fresh = errorsIn(doc).filter((e) => !before.errors.includes(e))
  if (form && !said && fresh.length) return { state: 'rejected', note: fresh[0] }
  return { state: 'waiting', note: '' }
}

// ---- The bar on the page: what will happen, and a way to stop it. There is no "send now". ----

let bar: { box: HTMLElement; text: HTMLElement; stale: ReturnType<typeof setTimeout> } | null = null
let cancelled = false
function hide(): void {
  if (bar) clearTimeout(bar.stale)
  bar?.box.remove()
  bar = null
}
/** Show the seconds left; null takes the bar away. Returns whether the user pressed Cancel. */
export function countdown(left: number | null): boolean {
  if (left === null) {
    hide()
    return cancelled
  }
  if (cancelled) return true // for good, on this page
  if (!bar) {
    const box = document.createElement('div')
    const root = box.attachShadow({ mode: 'closed' })
    const wrap = document.createElement('div')
    wrap.setAttribute('style', 'position:fixed;inset:0 0 auto 0;z-index:2147483647;display:flex;gap:16px;align-items:center;justify-content:center;padding:14px;background:#0a0a0a;color:#fff;font:600 16px/1.4 system-ui')
    const text = document.createElement('span')
    const stop = document.createElement('button')
    stop.type = 'button'
    stop.textContent = 'Cancel'
    stop.setAttribute('style', 'min-height:36px;padding:0 18px;border:0;border-radius:8px;background:#fff;color:#0a0a0a;font:inherit;cursor:pointer')
    stop.addEventListener('click', () => { cancelled = true; hide() })
    wrap.append(text, stop)
    root.append(wrap)
    document.documentElement.append(box)
    bar = { box, text, stale: setTimeout(hide, 0) }
  }
  clearTimeout(bar.stale)
  bar.stale = setTimeout(hide, 4000) // the window that counts is gone: so is the bar
  bar.text.textContent = `JobScoop submits this application in ${left} seconds`
  return cancelled
}

const submitter = { facts: (job: Job) => facts(job), press: (a: Parameters<typeof press>[0]) => press(a), outcome: (b: Before) => outcome(b), countdown }
export type Submitter = typeof submitter
;(globalThis as { jobscoopSubmit?: Submitter }).jobscoopSubmit ??= submitter
