import type { Kind, Question } from './types.ts'

const ASHBY = '.ashby-application-form-container'
const BOX = [
  '.ashby-application-form-field-entry', '[data-field-path]', '.application-question', '.field-wrapper',
  '[role="radiogroup"]', 'fieldset', '[class*="formField" i]', '.field', '.form-group',
].join(',')

export const clean = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim()

/** A question's text without its "required" marks. */
const plain = (s: string): string =>
  clean(s.replace(/[*✱]/g, ' ').replace(/\(\s*required\s*\)/gi, ' ')).replace(/\s*:$/, '')

/** The key an answer is saved under: the question's words only. */
export const questionKey = (label: string): string =>
  label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Where the application form is, or null when this page (or frame) has none. A page may have
 *  other forms (newsletter, search), so it must ask for a file and an email or name. */
export function findForm(doc: Document): HTMLElement | null {
  const looksRight = (el: Element): boolean =>
    !!el.querySelector('input[type="file"]') &&
    !!el.querySelector('input[type="email"], input[id*="email" i], input[name*="email" i], input[name*="name" i]')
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
  '.ashby-application-form-question-title', '.application-label .text', '.application-label', 'legend', '.upload-label', 'label',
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
    return named || clean(headingOf(box)?.textContent) || clean(el.getAttribute('aria-label'))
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
  clean(labelFor(el)?.textContent) ||
  clean(el.getAttribute('aria-label')) || clean((el as HTMLInputElement).value)

function kindOf(el: HTMLElement): Kind | null {
  if (el instanceof HTMLTextAreaElement) return seen(el) ? 'long' : null
  if (el instanceof HTMLSelectElement) return seen(el) ? 'select' : null
  const type = (el as HTMLInputElement).type
  if (type === 'file') return 'file'
  if (type === 'radio') return 'radio'
  if (type === 'checkbox') return 'checks'
  if (['hidden', 'submit', 'button', 'reset', 'image', 'password', 'search'].includes(type)) return null
  if (!seen(el)) return null
  if (el.getAttribute('role') === 'combobox') return 'combo'
  return el.matches('.location-input') ? 'lookup' : 'text'
}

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

  const all = form.querySelectorAll<HTMLElement>('input, textarea, select, .ashby-application-form-input-yesno')
  for (const el of all) {
    if (el.closest('.ashby-application-form-autofill-pane')) continue // Ashby's own resume reader
    const box = el.closest<HTMLElement>(BOX) ?? el.parentElement ?? el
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
    const options = el instanceof HTMLSelectElement
      ? [...el.options].filter((o) => o.value).map((o) => clean(o.textContent)) : []
    add(kind, [el], box, rawLabel(el, box, false), options)
  }
  for (const q of out) if (q.kind === 'checks' && q.controls.length === 1) q.kind = 'tick'
  // An untitled, optional upload box next to a titled one belongs to the page, not to the form.
  const titledFile = out.some((q) => q.kind === 'file' && q.label)
  return out.filter((q) => q.kind !== 'file' || q.label || q.required || !titledFile)
}
