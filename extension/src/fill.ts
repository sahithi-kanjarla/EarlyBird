import { answerFor, isWritten, maySave, pickOption } from './match.ts'
import { clean, exactKey, findForm, optionText, questionKey, scan } from './scan.ts'
import type { Question, Resume, Row, Store } from './types.ts'

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function until<T>(get: () => T | null | undefined | false, ms: number): Promise<T | null> {
  for (const end = Date.now() + ms; ; await wait(60)) {
    const got = get()
    if (got) return got
    if (Date.now() > end) return null
  }
}

/** The only place that clicks. It refuses anything that could send the form or leave the page. */
export function safeClick(el: HTMLElement): void {
  const button = el.closest<HTMLElement>('button, input, a')
  const type = button?.getAttribute('type')
  const inForm = !!button?.closest('form')
  const sends =
    button?.tagName === 'A' || type === 'submit' || type === 'image' ||
    (button?.tagName === 'BUTTON' && inForm && type !== 'button') ||
    /\b(submit|apply)\b/i.test(button?.tagName === 'BUTTON' ? (button.textContent ?? '') : '')
  if (sends) throw new Error('Refused to click a button that could send the form')
  el.click()
}

/** Write as the page's own code expects: React ignores a plain `.value =`. */
function setValue(el: HTMLElement, value: string): void {
  const proto = Object.getPrototypeOf(el) as object
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

/** What a question holds now, read from the page. '' = empty. */
export function read(q: Question): string {
  const el = q.controls[0] as HTMLInputElement
  switch (q.kind) {
    case 'select': {
      const s = q.controls[0] as unknown as HTMLSelectElement
      return s.value ? clean(s.selectedOptions[0]?.textContent) : ''
    }
    case 'radio':
    case 'checks':
    case 'tick':
      return q.controls.filter((c) => (c as HTMLInputElement).checked).map(optionText).join(', ')
    case 'yesno':
      return clean(q.controls.find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent)
    case 'combo': {
      const shown = el.closest('.select__control, [class*="control"]')?.querySelector('[class*="single-value"], [class*="singleValue"]')
      return clean(shown?.textContent) || clean(el.value)
    }
    case 'file':
      return el.files?.[0]?.name || clean(q.box.querySelector<HTMLInputElement>('input.resume-filename')?.value) || attachedName(q)
    case 'other': {
      const shown = el.tagName === 'INPUT' ? clean(el.value) : clean(el.querySelector('lyte-drop-button')?.textContent)
      return /^-?none-?$/i.test(shown) ? '' : shown
    }
    default:
      return clean(el.value)
  }
}

/** Some sites empty the file box and show the file's name next to it. */
const attachedName = (q: Question): string =>
  clean(q.box.textContent).match(/[^\s/\\]+(?: [^\s/\\]+)*\.(pdf|docx?|rtf|txt|odt)\b/i)?.[0] ?? ''

function attach(q: Question, resume: Resume): void {
  const el = q.controls[0] as HTMLInputElement
  const bytes = Uint8Array.from(atob(resume.base64), (c) => c.charCodeAt(0))
  const files = new DataTransfer()
  files.items.add(new File([bytes], resume.name, { type: resume.type }))
  el.files = files.files
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

/** The list a search box has opened. */
function openOptions(el: HTMLElement): HTMLElement[] {
  const doc = el.ownerDocument
  const own = doc.getElementById(el.getAttribute('aria-controls') ?? '') ?? doc.getElementById(el.getAttribute('aria-owns') ?? '')
  const near = el.closest('.application-question')?.querySelector<HTMLElement>('.dropdown-results')
  const items = own ? own.querySelectorAll<HTMLElement>('[role="option"]')
    : near ? near.querySelectorAll<HTMLElement>(':scope > *')
      : doc.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')
  return [...items].filter((o) => clean(o.textContent))
}

async function choose(q: Question, value: string, near: string): Promise<boolean> {
  const el = q.controls[0] as HTMLInputElement
  el.focus()
  if (q.kind === 'combo') {
    const control = el.closest<HTMLElement>('.select__control') ?? el
    control.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    control.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
  }
  setValue(el, value)
  // Lever starts its search on a key press. Always the last letter typed, never Enter.
  for (const type of ['keydown', 'keyup']) el.dispatchEvent(new KeyboardEvent(type, { bubbles: true, key: value.slice(-1) }))
  let options: HTMLElement[] = []
  const at = await until(() => {
    options = openOptions(el)
    const i = pickOption(options.map((o) => clean(o.textContent)), value, near)
    return i >= 0 ? { i } : null
  }, 3500)
  if (!at) {
    setValue(el, '')
    el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
    el.blur()
    return false
  }
  const option = options[at.i]
  const picked = clean(option.textContent)
  for (const type of ['mousemove', 'mouseover', 'mousedown', 'mouseup']) {
    option.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0 }))
  }
  safeClick(option)
  const ok = await until(() => exactKey(read(q)) && exactKey(picked).startsWith(exactKey(read(q)).slice(0, 12)), 800)
  el.blur()
  return !!ok
}

/** A number box that names its unit ("in LPA", "in days") takes only the number of "10 LPA". */
export function forNumberBox(value: string, label: string): string {
  if (/^(immediate(ly)?|none)$/i.test(value.trim()) && / days? /.test(` ${questionKey(label)} `)) return '0'
  const m = value.match(/^(\d+(?:\.\d+)?)\s*([a-z]+)$/i)
  return m && ` ${questionKey(label)} `.includes(` ${m[2].toLowerCase()} `) ? m[1] : value
}

const CALLING: Record<string, string> = { india: '91', 'united states': '1', usa: '1', canada: '1', 'united kingdom': '44', uk: '44', australia: '61', singapore: '65', germany: '49', ireland: '353', netherlands: '31', 'united arab emirates': '971', uae: '971' }
interface Fitted { value: string; note: string }

/** A phone box with the country code in a box of its own: the code there, the rest here. */
export function phoneFor(q: Question, value: string, country: string): Fitted | null {
  const list = q.box.querySelector<HTMLSelectElement>('select.countryCode, select[name$=".countryCode"]')
  const shown = q.box.querySelector('.flag-drop-code')
  if (!list && !shown) return { value, note: '' }
  const digits = value.replace(/\D/g, '')
  if (!value.trim().startsWith('+')) return { value: digits, note: 'Check the country code next to it' }
  const code = CALLING[country.trim().toLowerCase()]
  if (!code || !digits.startsWith(code)) return null
  const rest = digits.slice(code.length)
  const option = list && [...list.options].find((o) => [o.value, o.textContent].some((t) => (t ?? '').replace(/[^\d]/g, '') === code))
  if (list && option) {
    setValue(list, option.value)
    return { value: rest, note: '' }
  }
  return shown?.textContent?.replace(/\D/g, '') === code ? { value: rest, note: '' } : { value: rest, note: `Set the country code next to it to +${code}` }
}

/** "10 LPA" for a box that takes a plain yearly amount in rupees. Null when that is not sure. */
export function moneyFor(q: Question, value: string): Fitted | null {
  const el = q.controls[0] as HTMLInputElement
  if (!/salary\.amount$/i.test(el.name) && !el.closest('crux-number-component')) return { value, note: '' }
  const pick = q.box.querySelector<HTMLSelectElement>('select[name$=".currency"]')
  const fixed = q.box.querySelector<HTMLInputElement>('input[name$=".currency"]')
  const inr = pick ? [...pick.options].find((o) => /\bINR\b/.test(`${o.value} ${o.textContent}`)) : undefined
  const rupees = fixed ? fixed.value === 'INR' : pick ? !!inr : /₹/.test(q.box.textContent ?? '')
  const m = /^(?:inr|rs\.?|₹)?\s*(\d+(?:\.\d+)?)\s*(lpa|lakhs?( per (annum|year))?)$/i.exec(value.trim())
  if (!m || !rupees) return null
  if (pick && inr) setValue(pick, inr.value)
  return { value: String(Math.round(Number(m[1]) * 100_000)), note: `${value} as a yearly amount in rupees: check it` }
}

/** Put `value` in the question, then read it back. False when the page did not take it. */
export async function write(q: Question, wanted: string, near = ''): Promise<boolean> {
  const el = q.controls[0] as HTMLInputElement
  const value = el.type === 'number' ? forNumberBox(wanted, q.label) : wanted
  switch (q.kind) {
    case 'text':
    case 'long': {
      if (el.type === 'number' && !/^\d+(\.\d+)?$/.test(value)) return false
      if (el.type === 'date' && !/^\d{4}-\d\d-\d\d$/.test(value)) return false
      if (el.maxLength > 0 && value.length > el.maxLength) return false
      el.focus()
      setValue(el, value)
      el.blur()
      await wait(30)
      const digits = (s: string): string => s.replace(/\D/g, '')
      // Some boxes write a number their own way: 1000000 becomes 10,00,000.
      const bare = (s: string): string => s.replace(/,/g, '').trim()
      return el.value.trim() === value.trim() || (/^\d+$/.test(value) && bare(el.value) === value) || (el.type === 'tel' && digits(el.value) !== '' && digits(value).endsWith(digits(el.value)))
    }
    case 'select': {
      const s = q.controls[0] as unknown as HTMLSelectElement
      const real = [...s.options].filter((o) => o.value)
      const i = pickOption(real.map((o) => clean(o.textContent)), value, near)
      if (i < 0) return false
      setValue(s, real[i].value)
      await wait(30)
      return s.value === real[i].value
    }
    case 'radio':
    case 'yesno': {
      const i = pickOption(q.options, value, near)
      if (i < 0) return false
      safeClick(q.controls[i])
      return !!(await until(() => exactKey(read(q)) === exactKey(q.options[i]), 600))
    }
    case 'combo':
    case 'lookup':
      return choose(q, value, near)
    default:
      return false
  }
}

const row = (q: Question, status: Row['status'], note: string, value = '', reusable = false): Row => ({
  id: q.id, label: q.label || 'Question without a title', kind: q.kind, required: q.required, status, note, value,
  canSave: maySave(q), open: isWritten(q) && !value, reusable: reusable && maySave(q),
})

/** Tries the answer, then other true ways to say it when the page has a fixed list. */
async function writeAny(q: Question, value: string, also: string[] | undefined, near: string): Promise<boolean> {
  if (q.kind === 'text' || q.kind === 'long' || q.kind === 'lookup') return write(q, value, near)
  const all = [value, ...(also ?? [])]
  if (q.options.length) {
    const fits = all.find((v) => pickOption(q.options, v, near) >= 0)
    return fits !== undefined && write(q, fits, near)
  }
  for (const v of all.slice(0, 4)) if (await write(q, v, near)) return true
  return false
}

/** Fill what the user's details answer. Never submits, never replaces what was there before.
 *  `rightPage` says whether the page is still about the job the files were made for; it is asked
 *  again right before a file is attached, as some sites change page without loading. */
export async function fillForm(doc: Document, store: Store, rightPage: () => boolean = () => true): Promise<Row[] | null> {
  const form = findForm(doc)
  if (!form || !rightPage()) return null
  const { details, resume, letter } = store
  const has = { resume: !!resume, letter: !!letter }
  const before = new Map(scan(form).map((q) => [q.id, read(q)]))
  const rows = new Map<string, Row>()
  const fixes = new Set<string>()
  // "If yes, please explain" can be there twice and mean two things.
  const times = new Map<string, number>()
  for (const q of scan(form)) times.set(exactKey(q.label), (times.get(exactKey(q.label)) ?? 0) + 1)

  // The resume goes first: some sites read it and fill boxes themselves, and may redraw the form.
  for (const q of scan(form)) {
    if (q.kind !== 'file') continue
    const a = answerFor(q, store, has)
    const file = a.do === 'resume' ? resume : a.do === 'letter' ? letter?.file : null
    if (before.get(q.id) && file && before.get(q.id)!.includes(file.name)) rows.set(q.id, row(q, 'filled', 'Make sure its name shows on the page', file.name))
    else if (before.get(q.id)) rows.set(q.id, row(q, 'kept', store.job && a.do === 'resume' ? 'A file was already attached: check it is the right one' : 'Already attached', before.get(q.id)))
    else if (file) {
      if (!rightPage()) return null
      attach(q, file)
      const ok = await until(() => read(find(form, q.id) ?? q).includes(file.name), 4000)
      rows.set(q.id, ok ? row(q, 'filled', 'Make sure its name shows on the page', file.name) : row(q, 'needs', 'The site did not take the file: attach it yourself'))
      await wait(300)
      await until(() => ![...form.querySelectorAll<HTMLElement>('.resume-upload-working, .loader-container')].some((e) => e.offsetParent), 10000)
    } else if (a.do === 'yours' || a.do === 'leave') {
      rows.set(q.id, row(q, a.do === 'yours' ? 'yours' : q.required ? 'needs' : 'optional', a.note))
    }
  }

  for (const { id } of scan(form)) {
    const q = find(form, id) // the page may have redrawn it since
    if (!q || rows.has(id)) continue
    const found = answerFor(q, store, has)
    const twice = found.do === 'fill' && found.mine && (times.get(exactKey(q.label)) ?? 0) > 1
    const a = twice ? { ...found, sure: false, once: true, note: 'This question is here more than once: check this is the right answer' } : found.do === 'letter' && letter
      ? { do: 'fill' as const, value: letter.text, sure: true, note: 'The letter you chose for this job', also: undefined, once: true } : found
    if (!rightPage()) return null
    const old = before.get(id) ?? ''
    // Sites read "2022 - 2026" in a resume as January to December. The user's own months win.
    const wrong = !!old && a.do === 'fill' && !!a.fix && ![a.value, ...(a.also ?? [])].some((v) => exactKey(v) === exactKey(old))
    if (a.do === 'fill' && a.fix) fixes.add(id)
    if (old && a.do === 'yours') rows.set(id, row(q, 'yours', 'You answered this', old))
    else if (old && !wrong) {
      const same = a.do === 'fill' && exactKey(a.value) === exactKey(old)
      rows.set(id, row(q, same ? 'filled' : 'kept', same ? '' : 'You had filled this: left as it was', old))
    } else if (a.do === 'fill') {
      const fitted = q.kind !== 'text' ? { value: a.value, note: '' } : a.value === details.phone && a.value ? phoneFor(q, a.value, details.country) : moneyFor(q, a.value)
      if (!fitted) {
        rows.set(id, row(q, q.required ? 'needs' : 'optional', `This box wants "${a.value}" written another way: type it yourself`))
        continue
      }
      let ok = await writeAny(q, fitted.value, a.also, details.country)
      if (!ok && (q.kind === 'text' || q.kind === 'long')) {
        await wait(500) // the page may still be redrawing after the resume: try once more
        const again = find(form, id)
        ok = !!again && !read(again) && (await write(again, fitted.value, details.country))
      }
      const now = ok ? read(find(form, id) ?? q) : ''
      // A place list can hold the same city twice, under another state.
      const place = (q.kind === 'combo' || q.kind === 'lookup') && now.includes(',')
      if (ok) rows.set(id, row(q, a.sure && !place && !fitted.note && !wrong ? 'filled' : 'check', (wrong ? `It said “${old}”. Changed to what you told us` : '') || fitted.note || a.note || (place ? 'Check the state and country' : ''), now, a.do === 'fill' && !a.once))
      else rows.set(id, row(q, q.required ? 'needs' : 'optional', `Could not enter "${a.value}" here`))
    } else if (a.do === 'yours' || a.do === 'leave') {
      const guess = a.do === 'leave' && resume && !['checks', 'other', 'file'].includes(q.kind) ? read(q) : ''
      if (guess) rows.set(id, row(q, 'check', 'The site filled this in, maybe from your resume: check it', guess))
      else rows.set(id, row(q, a.do === 'yours' ? 'yours' : q.required ? 'needs' : 'optional', a.note))
    }
  }

  // Read everything once more: a site may have changed an answer after we wrote it.
  await wait(400)
  const now = new Map(scan(form).map((q) => [q.id, q]))
  for (const [id, r] of rows) {
    const q = now.get(id)
    if (q?.kind === 'file' && r.status === 'filled' && !read(q).includes(r.value)) {
      rows.set(id, { ...r, value: read(q), status: 'needs', note: 'The site let go of the file: attach it yourself' })
    }
    if (!q || q.kind === 'file' || !(r.status === 'filled' || r.status === 'check')) continue
    let value = read(q)
    if (!value && (q.kind === 'text' || q.kind === 'long') && (await write(q, r.value))) {
      await wait(400)
      value = read(find(form, id) ?? q)
    }
    // The site read the resume after we wrote this: write it once more.
    if (value && fixes.has(id) && exactKey(value) !== exactKey(r.value) && (await write(q, r.value))) value = read(find(form, id) ?? q)
    if (exactKey(value) !== exactKey(r.value)) {
      rows.set(id, { ...r, value, status: value ? 'check' : 'needs', note: value ? 'The site changed this answer' : 'The site cleared this answer' })
    }
  }
  return [...rows.values()]
}

/** No longer than the box allows, cut after a whole sentence. */
export function within(answer: string, max: number): string {
  if (max <= 0 || answer.length <= max) return answer
  const cut = answer.slice(0, max)
  return cut.slice(0, Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'), cut.endsWith('.') ? cut.length - 1 : -1) + 1)
}

/** Write drafted answers into boxes that are still empty. Returns what the page took. */
export async function addDrafts(form: HTMLElement, drafts: { id: string; answer: string }[]): Promise<{ id: string; value: string }[]> {
  const done: { id: string; value: string }[] = []
  for (const d of drafts) {
    const q = find(form, d.id)
    const text = within(d.answer, (q?.controls[0] as HTMLTextAreaElement | undefined)?.maxLength ?? -1)
    if (!q || !text || !isWritten(q) || read(q) || !(await write(q, text))) continue
    done.push({ id: d.id, value: read(find(form, d.id) ?? q) })
  }
  return done
}

export const find = (form: HTMLElement, id: string): Question | undefined => scan(form).find((q) => q.id === id)
