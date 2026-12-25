import type { Kind, Question } from './types.ts'

const ASHBY = '.ashby-application-form-container'
const BOX = [
  '.ashby-application-form-field-entry', '[data-field-path]', '.application-question', '.field-wrapper',
  '.crc-form-row[class*="crc-rec-form_"]', '#resume-droppable', '[role="radiogroup"]', 'fieldset', '[class*="formField" i]', '.field', '.form-group',
].join(',')

export const clean = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim()

/** A question's text without its "required" marks. */
const plain = (s: string): string =>
  clean(s.replace(/[*✱]/g, ' ').replace(/\(\s*required\s*\)/gi, ' ')).replace(/\s*:$/, '')

/** The key an answer is saved under: the question's words only. */
export const questionKey = (label: string): string =>
  label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** The same words with the signs that change the meaning, so C, C++ and C# stay three things, and
 *  "> 3 years" is not "< 3 years". For saved answers, lists, and reading an answer back. */
export const exactKey = (s: string): string =>
  s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}+#<>=≤≥$₹€£%./&-]+/gu, ' ')
    .replace(/[./&-]+(?=\s|$)/g, ' ').replace(/(^|\s)[/&-]+(?=\s)/g, ' ').replace(/\s+/g, ' ').trim()

/** Where the application form is, or null when this page (or frame) has none. A page may have
 *  other forms (newsletter, search), so it must ask for a file and an email or name. */
export function findForm(doc: Document): HTMLElement | null {
  const looksRight = (el: Element): boolean =>
    !!el.querySelector('input[type="file"]') &&
    !!el.querySelector('input[type="email"], input[id*="email" i], input[name*="email" i], input[name*="name" i], crux-email-component')
  const ashby = doc.querySelector(ASHBY)
  if (ashby?.parentElement && looksRight(ashby.parentElement)) return ashby.parentElement
  return [...doc.forms].find(looksRight) ?? null
}

/** False for boxes a person cannot see: sites hide some to catch bots. */
function seen(el: HTMLElement): boolean {
  if (el.closest('[aria-hidden="true"]')) return false
  if (el.tabIndex === -1 && el.getAttribute('role') !== 'combobox') return false
  if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
    return false
  }
  const r = el.getBoundingClientRect()
  return !(r.right < 0 || r.bottom + window.scrollY < 0)
}

function byIds(el: Element, attr: string): string {
  const ids = (el.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean)
  return clean(ids.map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '').join(' '))
}

const labelFor = (el: HTMLElement): HTMLElement | null => (el as HTMLInputElement).labels?.[0] ?? null

const HEADINGS = [
  '.ashby-application-form-question-title', '.crc-label-text', '.application-label .text', '.application-label', 'legend', '.upload-label', 'label',
]
function headingOf(box: HTMLElement): HTMLElement | null {
  if (!box.matches(BOX)) return null // not a question's own box: a title in it may belong to another
  for (const h of HEADINGS) {
    const found = box.querySelector<HTMLElement>(h)
    if (clean(found?.textContent)) return found
  }
  return null
}

/** The question in raw text, "required" marks included. */
function rawLabel(el: HTMLElement, box: HTMLElement, group: boolean): string {
  if (group || (el as HTMLInputElement).type === 'file') {
    const outer = el.closest<HTMLElement>('[role="group"][aria-labelledby], [role="radiogroup"][aria-labelledby]')
    const named = outer ? byIds(outer, 'aria-labelledby') : ''
    return named || clean(headingOf(box)?.textContent) || clean(el.getAttribute('aria-label')) || (group ? '' : clean(labelFor(el)?.textContent))
  }
  if (el.closest('.application-question')) return clean(headingOf(box)?.textContent)
  return (
    clean(labelFor(el)?.textContent) || byIds(el, 'aria-labelledby') ||
    clean(headingOf(box)?.textContent) || clean(el.getAttribute('aria-label')) ||
    clean(el.getAttribute('placeholder'))
  )
}

/** The words next to one radio button or tick box. */
export const optionText = (el: HTMLElement): string =>
  clean(labelFor(el)?.textContent) || clean(el.getAttribute('aria-label')) ||
  // Keka writes the agreement next to the box, without tying the two together.
  (el.nextElementSibling?.matches('span, p') ? clean(el.nextElementSibling.textContent) : '') || clean((el as HTMLInputElement).value)

const SECRET_NAME = /pass(word|code|phrase)|passwd|\bpwd\b|\botp\b|one[-_ ]?time[-_ ]?(code|pin)|(verification|security|confirmation|access|auth\w*|login|2fa|mfa)[-_ ]?code|captcha|cvv|card[-_ ]?number|\b(enter|type) (the |your )?([\w-]+ )?code\b|\bcode (we|that|was|sent)\b|\d[- ]digit/i
/** Passwords, email codes and captchas. The helper does not even read these boxes. */
export function isSecret(el: HTMLElement): boolean {
  const i = el as HTMLInputElement
  if (i.type === 'password' || /password|one-time-code|^cc-/.test(i.getAttribute('autocomplete') ?? '')) return true
  if (el.closest('.g-recaptcha, .h-captcha, .cf-turnstile, [data-sitekey]')) return true
  if (i.maxLength === 1 && (i.form ?? el.closest('fieldset, div'))!.querySelectorAll('input[maxlength="1"]').length >= 4) return true // one box per digit
  const words = [i.name, i.id]
  // A long question may talk about passwords or captchas without asking for one.
  if (el.tagName === 'INPUT') words.push(...[i.getAttribute('placeholder'), i.getAttribute('aria-label'), labelFor(el)?.textContent, byIds(el, 'aria-labelledby')].map((w) => w ?? '').filter((w) => w.length < 60))
  return words.some((w) => SECRET_NAME.test(w))
}

/** The title above a box can be what asks for the code. */
const secretTitle = (el: HTMLElement, label: string): boolean => el.tagName === 'INPUT' && label.length < 60 && SECRET_NAME.test(label)

/** True when a visible box asks for a password or a code. */
export function asksSecret(root: ParentNode): boolean {
  return [...root.querySelectorAll<HTMLElement>('input')].some((el) => {
    if (['hidden', 'submit', 'button', 'reset', 'image', 'radio', 'checkbox', 'file'].includes((el as HTMLInputElement).type) || !seen(el)) return false
    if (el.closest('.g-recaptcha, .h-captcha, .cf-turnstile')) return false
    return isSecret(el) || secretTitle(el, plain(rawLabel(el, el.closest<HTMLElement>(BOX) ?? el.parentElement ?? el, false)))
  })
}

/** Parts that belong to another box: its country code, currency, unit, or the shown file name. */
const PART = '.countryCode, [name$=".countryCode"], [name$=".currency"], [name="workExperience.months"], .resume-filename, [readonly]:not([name]), .zrc-cc-dropbox input, .cnl-firstname-row lyte-dropdown *'

function kindOf(el: HTMLElement): Kind | null {
  if (el.matches(PART)) return null
  if (['INPUT', 'TEXTAREA'].includes(el.tagName) && !['radio', 'checkbox', 'file'].includes((el as HTMLInputElement).type) && isSecret(el)) return null
  if (el instanceof HTMLTextAreaElement) return seen(el) ? 'long' : null
  if (el instanceof HTMLSelectElement) return seen(el) ? 'select' : null
  const type = (el as HTMLInputElement).type
  if (type === 'file') return 'file'
  if (type === 'radio') return 'radio'
  if (type === 'checkbox') return 'checks'
  if (['hidden', 'submit', 'button', 'reset', 'image', 'password', 'search'].includes(type)) return null
  if (!seen(el)) return null
  if ((el as HTMLInputElement).readOnly) return 'other' // a date picker, for example
  if (el.getAttribute('role') === 'combobox') return 'combo'
  return el.matches('.location-input') ? 'lookup' : 'text'
}

/** The same as `scan`; the name says that `box` is a login page, not an application. */
export const scanInputs = (box: HTMLElement): Question[] => scan(box)

/** Every question of the form, in page order. */
export function scan(form: HTMLElement): Question[] {
  const out: Question[] = []
  const groups = new Map<string, Question>()
  const counts = new Map<string, number>()
  const boxNumber = new Map<HTMLElement, number>()

  const add = (kind: Kind, controls: HTMLElement[], box: HTMLElement, raw: string, options: string[]) => {
    const label = plain(raw)
    const first = controls[0] as HTMLInputElement
    const required =
      first.required === true || first.getAttribute('aria-required') === 'true' ||
      !!first.closest('[role="group"][aria-required="true"]') || /[*✱]|\(\s*required\s*\)/i.test(raw) ||
      /(^|\s)_required/.test(headingOf(box)?.className ?? '')
    const base = `${questionKey(label) || first.name || 'question'}|${kind}`
    const n = counts.get(base) ?? 0
    counts.set(base, n + 1)
    const q: Question = { id: `${base}|${n}`, label, kind, required, options, controls, box }
    out.push(q)
    return q
  }

  const all = form.querySelectorAll<HTMLElement>('input, textarea, select, .ashby-application-form-input-yesno, crux-picklist-component, crux-multi-select-component')
  for (const el of all) {
    if (el.closest('.ashby-application-form-autofill-pane')) continue // Ashby's own resume reader
    const box = el.closest<HTMLElement>(BOX) ?? el.parentElement ?? el
    if (el.tagName.startsWith('CRUX-')) {
      // Zoho's own menus are no form controls. Shown to the user, so none is forgotten.
      if (seen(el) || el.tabIndex === -1) add('other', [el], box, el.closest('.cnl-firstname-row') ? 'Title (Mr, Ms)' : clean(headingOf(box)?.textContent), [])
      continue
    }
    if (el.closest('crux-picklist-component, crux-multi-select-component')) continue
    if (el.matches('.ashby-application-form-input-yesno')) {
      const buttons = [...el.querySelectorAll<HTMLElement>('button[data-option]')]
      if (buttons.length) add('yesno', buttons, box, rawLabel(el, box, true), buttons.map((b) => clean(b.textContent)))
      continue
    }
    if (el.closest('.ashby-application-form-input-yesno')) continue
    const kind = kindOf(el)
    if (!kind) continue
    if (kind === 'radio' || kind === 'checks') {
      if (!boxNumber.has(box)) boxNumber.set(box, boxNumber.size)
      const key = kind === 'radio'
        ? `radio|${(el as HTMLInputElement).name || boxNumber.get(box)}`
        : `checks|${boxNumber.get(box)}`
      const known = groups.get(key)
      if (known) {
        known.controls.push(el)
        known.options.push(optionText(el))
        continue
      }
      groups.set(key, add(kind, [el], box, rawLabel(el, box, true), [optionText(el)]))
      continue
    }
    if (kind === 'text' && secretTitle(el, plain(rawLabel(el, box, false)))) continue
    // Keka draws its resume box twice, for a wide and a narrow screen.
    if (kind === 'file' && el.dataset.fieldIdentifier === 'resume') {
      if (!out.some((q) => q.kind === 'file' && q.label === 'Resume')) add('file', [el], form.querySelector<HTMLElement>('#resume-droppable')?.parentElement ?? box, 'Resume *', [])
      continue
    }
    const options = el instanceof HTMLSelectElement
      ? [...el.options].filter((o) => o.value).map((o) => clean(o.textContent)) : []
    add(kind, [el], box, rawLabel(el, box, false), options)
  }
  for (const q of out) {
    if (q.kind !== 'checks' || q.controls.length !== 1) continue
    q.kind = 'tick'
    q.label ||= q.options[0] ?? ''
  }
  // An untitled, optional upload box next to a titled one belongs to the page, not to the form.
  const titledFile = out.some((q) => q.kind === 'file' && q.label)
  return out.filter((q) => q.kind !== 'file' || q.label || q.required || !titledFile)
}
