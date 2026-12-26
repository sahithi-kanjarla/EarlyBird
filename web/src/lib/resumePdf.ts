// The resume as a real PDF, made in the browser with pdf-lib (MIT). Plain text in reading order,
// so hiring systems can read it, and always exactly one A4 page: the content is measured with the
// same code that draws it, and lines are left out until it fits. Fonts never shrink.
import type { PDFFont, PDFPage } from 'pdf-lib'
import type { Bank, Chosen, Content } from './byok'
import { fitPage, type Extras, type Fit } from './onePage'
import type { Header } from './resumeHeader'
import type { BankEntry } from './byok'
import { NO_RULES, SECTION_LABEL, type ResumeRules, type Section } from './resumeRules'

const PAGE = { w: 595.28, h: 841.89, x: 43.2, top: 34, bottom: 34 } // A4, 0.6in sides
const SIZE = 10
const LEAD = 12
/** A page with little on it gets a little more air and slightly larger letters, never more than this. */
const MORE = { size: 1, lead: 3.4, section: 15, entry: 14, bullet: 3.5 }
const WIDE = PAGE.w - 2 * PAGE.x
const ROOM = PAGE.h - PAGE.top - PAGE.bottom

interface Run {
  text: string
  bold?: boolean
  italic?: boolean
  url?: string
}
interface Fonts {
  regular: PDFFont
  bold: PDFFont
  italic: PDFFont
}
/** Something to draw: `y` is measured from the top of the page area. */
type Op = { x: number; y: number; size: number; run: Run } | { rule: number }

const SWAP: Record<string, string> = { '₹': 'Rs. ', '→': '->', '←': '<-', '≥': '>=', '≤': '<=', '≈': '~', '−': '-', '‑': '-', '×': 'x', '✓': '', '\u00a0': ' ', '\u200b': '', '\u2009': ' ', '\u202f': ' ' }

/** Text the page's built-in fonts can show. `lost` collects what they cannot, so we can say so. */
export function printable(text: string, can: Set<number>, lost: Set<string>): string {
  let out = ''
  for (const c of text.replace(/(\d)\s*(?:--|–)\s*(\d)/g, '$1-$2').replace(/\s--\s/g, ' - ').normalize('NFC')) {
    const swapped = SWAP[c] ?? c
    if ([...swapped].every((x) => can.has(x.codePointAt(0)!))) out += swapped
    else {
      const base = c.normalize('NFKD').replace(/\p{M}/gu, '')
      if (base && [...base].every((x) => can.has(x.codePointAt(0)!))) out += base
      else lost.add(c)
    }
  }
  return out
}

/** "Built **4 pages** in React" as runs. */
export function runsOf(text: string): Run[] {
  return text.split(/\*\*(.+?)\*\*/g).flatMap((t, i) => (t ? [{ text: t, bold: i % 2 === 1 }] : []))
}

class Layout {
  ops: Op[] = []
  y = 0
  size: number
  lead: number
  air: number
  private fonts: Fonts
  private clean: (s: string) => string
  /** `air` 0 = tight, 1 = as open as allowed. */
  constructor(fonts: Fonts, clean: (s: string) => string, air = 0) {
    this.air = air
    this.size = SIZE + MORE.size * air
    this.lead = LEAD + MORE.lead * air
    this.fonts = fonts
    this.clean = clean
  }
  font(r: Run): PDFFont {
    return r.bold ? this.fonts.bold : r.italic ? this.fonts.italic : this.fonts.regular
  }
  width(runs: Run[], size: number): number {
    return runs.reduce((n, r) => n + this.font(r).widthOfTextAtSize(this.clean(r.text), size), 0)
  }
  /** Break runs into lines no wider than `width`. */
  wrap(runs: Run[], width: number, size: number): Run[][] {
    const lines: Run[][] = [[]]
    let used = 0
    for (const r of runs) {
      for (let word of this.clean(r.text).split(/(?<=\s)/)) {
        while (word) {
          const w = this.font(r).widthOfTextAtSize(word.trimEnd(), size)
          if (used && used + w > width) {
            lines.push([])
            used = 0
          }
          let part = word
          // One word wider than the page, like a long link: break it.
          while (!used && part.length > 1 && this.font(r).widthOfTextAtSize(part.trimEnd(), size) > width) part = part.slice(0, -1)
          const line = lines[lines.length - 1]
          const last = line[line.length - 1]
          if (last && last.bold === r.bold && last.italic === r.italic && last.url === r.url) last.text += part
          else line.push({ ...r, text: part })
          used += this.font(r).widthOfTextAtSize(part, size)
          word = word.slice(part.length)
        }
      }
    }
    return lines.filter((l) => l.length)
  }
  put(runs: Run[], x: number, y: number, size: number) {
    for (const run of runs) {
      this.ops.push({ x, y, size, run: { ...run, text: this.clean(run.text) } })
      x += this.width([run], size)
    }
  }
  paragraph(runs: Run[], indent = 0, size = this.size, lead = this.lead, center = false) {
    for (const line of this.wrap(runs, WIDE - indent, size)) {
      this.y += lead
      this.put(line, PAGE.x + (center ? (WIDE - this.width(line, size)) / 2 : indent), this.y, size)
    }
  }
  /** One line with something at the left and something at the right; a long left side wraps. */
  row(left: Run[], right: Run[]) {
    const r = this.width(right, this.size)
    const lines = this.wrap(left, Math.max(WIDE * 0.45, WIDE - r - 10), this.size)
    this.y += this.lead
    this.put(lines[0] ?? [], PAGE.x, this.y, this.size)
    if (r > WIDE * 0.55) for (const l of this.wrap(right, WIDE, this.size)) this.put(l, PAGE.x, (this.y += this.lead), this.size)
    else this.put(right, PAGE.x + WIDE - r, this.y, this.size)
    for (const l of lines.slice(1)) this.put(l, PAGE.x, (this.y += this.lead), this.size)
  }
  section(title: string) {
    this.y += 5 + MORE.section * this.air
    this.paragraph([{ text: title, bold: true }], 0, 12 + this.air, 14 + this.air)
    this.ops.push({ rule: this.y + 3 })
    this.y += 5 + 2 * this.air
  }
  bullets(items: string[]) {
    for (const b of items) {
      this.y += MORE.bullet * this.air
      this.put([{ text: '• ' }], PAGE.x + 4, this.y + this.lead, this.size)
      this.paragraph(runsOf(b), 14)
    }
  }
}

function layOut(bank: Bank, header: Header, c: Content, fonts: Fonts, clean: (s: string) => string, rules: ResumeRules, air = 0): Layout {
  const l = new Layout(fonts, clean, air)
  l.paragraph([{ text: header.name || bank.person?.name || '', bold: true }], 0, 17, 17, true)
  for (const line of header.lines) l.paragraph(line.map((b) => ({ text: b.text, url: b.url })), 0, l.size, l.lead + 1, true)
  const gap = (i: number) => void (l.y += i ? 3 + MORE.entry * air : 0)
  const draw: Record<Section, () => void> = {
    summary: () => {
      if (c.summary) {
        l.section(SECTION_LABEL.summary)
        l.paragraph(runsOf(c.summary))
      }
    },
    education: () => {
      if (bank.education?.length) {
        l.section(SECTION_LABEL.education)
        for (const e of bank.education) {
          l.row([{ text: e.degree, bold: true }], [{ text: e.dates ?? '', bold: true }])
          if (e.school || e.detail) l.row([{ text: e.school ?? '' }], runsOf(e.detail ?? ''))
        }
      }
    },
    skills: () => {
      if (c.skills.length) {
        l.section(SECTION_LABEL.skills)
        for (const [group, items] of c.skills) l.paragraph([{ text: `${group}: `, bold: true }, { text: items.join(', ') }])
      }
    },
    experience: () => {
      if (c.experience.length) {
        l.section(SECTION_LABEL.experience)
        c.experience.forEach((x: Chosen, i) => {
          gap(i)
          l.row([{ text: x.entry.org ?? x.entry.title ?? '', bold: true }], [{ text: x.entry.dates ?? '', bold: true }])
          if (x.entry.role || x.entry.location) l.row([{ text: x.entry.role ?? '', italic: true }], [{ text: x.entry.location ?? '', italic: true }])
          l.bullets(x.bullets)
        })
      }
    },
    projects: () => {
      if (c.projects.length) {
        l.section(SECTION_LABEL.projects)
        c.projects.forEach((x: Chosen, i) => {
          gap(i)
          const e = x.entry
          const links = (['live', 'github'] as const).flatMap((k): Run[] => (e.links?.[k] ? [{ text: ' | ' }, { text: k === 'live' ? 'Live Demo' : 'GitHub', url: e.links[k] }] : []))
          const name: Run[] = [{ text: `${e.title ?? ''}${e.tagline ? `: ${e.tagline}` : ''}`, bold: true }]
          if (e.note) name.push({ text: ` (${e.note})` })
          l.row(name, [{ text: (e.tech ?? []).slice(0, 4).join(', '), italic: true }, ...links])
          l.bullets(x.bullets)
        })
      }
    },
    achievements: () => {
      if (c.achievements.length) {
        l.section(SECTION_LABEL.achievements)
        l.bullets(c.achievements)
      }
    },
  }
  for (const s of rules.order) if (!rules.hide.includes(s)) draw[s]()
  return l
}

/** Only these links are made clickable; anything else stays plain text. */
const safeLink = (url: string | undefined) => (url && /^(https?:\/\/|mailto:)\S+$/i.test(url) ? url : undefined)

async function newDocument(title: string) {
  const lib = await import('pdf-lib')
  const doc = await lib.PDFDocument.create()
  doc.setTitle(title)
  doc.setCreator('JobScoop')
  doc.setProducer('JobScoop')
  const fonts: Fonts = {
    regular: await doc.embedFont(lib.StandardFonts.TimesRoman),
    bold: await doc.embedFont(lib.StandardFonts.TimesRomanBold),
    italic: await doc.embedFont(lib.StandardFonts.TimesRomanItalic),
  }
  const can = new Set(fonts.regular.getCharacterSet())
  const lost = new Set<string>()
  const draw = (l: Layout) => {
    const page: PDFPage = doc.addPage([PAGE.w, PAGE.h])
    const links = []
    for (const op of l.ops) {
      if ('rule' in op) {
        const y = PAGE.h - PAGE.top - op.rule
        page.drawLine({ start: { x: PAGE.x, y }, end: { x: PAGE.x + WIDE, y }, thickness: 0.5 })
        continue
      }
      if (!op.run.text) continue
      const font = l.font(op.run)
      const y = PAGE.h - PAGE.top - op.y
      page.drawText(op.run.text, { x: op.x, y, size: op.size, font })
      const url = safeLink(op.run.url)
      if (!url) continue
      const w = font.widthOfTextAtSize(op.run.text, op.size)
      page.drawLine({ start: { x: op.x, y: y - 1.5 }, end: { x: op.x + w, y: y - 1.5 }, thickness: 0.4 })
      links.push(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [op.x, y - 2, op.x + w, y + op.size], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: lib.PDFString.of(encodeURI(decodeSafe(url))) } })))
    }
    if (links.length) page.node.set(lib.PDFName.of('Annots'), doc.context.obj(links))
  }
  return { doc, fonts, lost, draw, clean: (s: string) => printable(s, can, lost) }
}
const decodeSafe = (u: string) => {
  try {
    return decodeURI(u)
  } catch {
    return u
  }
}

export interface ResumePdf {
  bytes: Uint8Array
  /** What is on the page after fitting. */
  content: Content
  full: number
  short: string
  /** Characters the PDF cannot show, for the user to know. */
  lost: string[]
  /** The words on the page, line by line. */
  text: string
}

function textOf(l: Layout): string {
  const lines = new Map<number, string[]>()
  const lastEnd = new Map<number, number>()
  for (const op of l.ops) {
    if ('rule' in op || !op.run.text) continue
    const line = lines.get(op.y) ?? []
    // Something at the right of the page is a new word, also when nothing separates the two.
    if (line.length && op.x - (lastEnd.get(op.y) ?? 0) > 3) line.push('  ')
    line.push(op.run.text)
    lines.set(op.y, line)
    lastEnd.set(op.y, op.x + l.width([op.run], op.size))
  }
  return [...lines].sort((a, b) => a[0] - b[0]).map(([, t]) => t.join('').trim()).join('\n')
}

/** Fit the content to one page by real measurement, then draw it. */
export async function resumePdf(bank: Bank, header: Header, content: Content, extras: Extras, score: (e: BankEntry) => number, rules: ResumeRules = NO_RULES): Promise<ResumePdf> {
  const pdf = await newDocument(`${header.name || bank.person?.name || 'Resume'} - Resume`)
  const size = (c: Content) => layOut(bank, header, c, pdf.fonts, pdf.clean, rules).y
  const fit: Fit = fitPage(bank, content, extras, score, { lines: ROOM, chars: 0 }, size, rules.always)
  const page = layOut(bank, header, fit.content, pdf.fonts, pdf.clean, rules)
  if (page.y > ROOM) throw new Error(rules.always.length ? 'What you marked “Always” is longer than one page. Mark fewer.' : 'Your summary, education and skills alone are longer than one page. Shorten them on your Profile page.')
  pdf.lost.clear()
  // Open the page up until it is full, or as open as it may be.
  let best = layOut(bank, header, fit.content, pdf.fonts, pdf.clean, rules)
  for (let low = 0, high = 1, air = 1, i = 0; i < 8; i++) {
    const roomy = layOut(bank, header, fit.content, pdf.fonts, pdf.clean, rules, air)
    if (roomy.y <= ROOM) {
      best = roomy
      low = air
    } else high = air
    if (low === 1) break
    air = (low + high) / 2
  }
  pdf.draw(best)
  return { bytes: await pdf.doc.save(), content: fit.content, full: fit.full, short: fit.short, lost: [...pdf.lost], text: textOf(best) }
}

/** A cover letter as a one-page PDF, for forms that ask for a file. */
export async function letterPdf(name: string, text: string): Promise<Uint8Array> {
  const pdf = await newDocument(`${name} - Cover letter`)
  const l = new Layout(pdf.fonts, pdf.clean)
  l.y = 30
  for (const line of text.split('\n')) {
    if (line.trim()) l.paragraph([{ text: line }], 0, 11, 15)
    else l.y += 9
  }
  if (l.y > ROOM) throw new Error('The cover letter is longer than one page. Please shorten it.')
  pdf.draw(l)
  return pdf.doc.save()
}

export function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(s)
}
