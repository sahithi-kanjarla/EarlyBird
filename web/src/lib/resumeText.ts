// The words of a resume PDF, line by line, read in this browser (pdf.js). Nothing is uploaded.

export interface Word {
  text: string
  x: number
  y: number
  width: number
  size: number
}
export interface Line {
  text: string
  /** How far it starts from the left edge of its column. Some PDFs draw their bullets as
   *  pictures, and then this is the only sign of one. */
  indent: number
}
export interface ResumeText {
  lines: Line[]
  links: string[]
}

const MAX_BYTES = 10_000_000
const MAX_PAGES = 6

const size = (l: Word[]) => l.reduce((n, w) => n + w.text.length, 0)
/** Most lines start at the same place. */
function aligned(words: Word[]): boolean {
  const starts = lines(words).map((l) => l[0].x)
  const edge = Math.min(...starts)
  return starts.length >= 5 && starts.filter((s) => s - edge < 20).length >= starts.length * 0.6
}

/** Where a page with two columns splits, or null for one column. Dates and places at the right end
 *  of a line are not a column. */
export function gutter(words: Word[], width: number): number | null {
  const all = size(words)
  let best: { x: number; crossing: number } | null = null
  for (let x = width * 0.22; x <= width * 0.78; x += 4) {
    const crossing = size(words.filter((w) => w.x < x - 1 && w.x + w.width > x + 1))
    if (crossing > all * 0.12 || (best && crossing >= best.crossing)) continue
    const right = words.filter((w) => w.x >= x - 1)
    const left = words.filter((w) => w.x + w.width <= x + 1)
    if (size(right) < all * 0.08 || size(left) < all * 0.08 || !aligned(left) || !aligned(right)) continue
    const rows = lines(right).map(join)
    if (rows.filter((r) => /\d{4}|present|\d\s*%|gpa/i.test(r)).length > rows.length * 0.3) continue
    best = { x, crossing }
  }
  return best?.x ?? null
}

/** Words on the same height, left to right, top to bottom. */
function lines(words: Word[]): Word[][] {
  const out: Word[][] = []
  for (const w of [...words].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const last = out.at(-1)
    if (last && Math.abs(last[0].y - w.y) <= Math.max(2, w.size * 0.35)) last.push(w)
    else out.push([w])
  }
  return out.map((l) => l.sort((a, b) => a.x - b.x))
}

/** A wide gap becomes a tab: it separates a title from the date at the end of the line. */
function join(line: Word[]): string {
  let s = ''
  line.forEach((w, i) => {
    const gap = i ? w.x - (line[i - 1].x + line[i - 1].width) : 0
    s += (i === 0 ? '' : gap > w.size * 1.8 ? '\t' : gap > w.size * 0.12 ? ' ' : '') + w.text
  })
  return s.normalize('NFKC').replace(/[^\S\t]+/g, ' ').replace(/ *\t */g, '\t').trim()
}

function column(words: Word[]): Line[] {
  const rows = lines(words)
  const edge = Math.min(...rows.map((l) => l[0].x))
  return rows.map((l) => ({ text: join(l), indent: l[0].x - edge })).filter((l) => l.text)
}

export function pageLines(words: Word[], width: number): Line[] {
  const x = gutter(words, width)
  if (x === null) return column(words)
  const left = words.filter((w) => w.x + w.width <= x + 1)
  const right = words.filter((w) => w.x >= x - 1)
  const across = words.filter((w) => !left.includes(w) && !right.includes(w))
  // Lines above both columns belong to the top of the page, also when they are short.
  const both = lines([...left, ...right])
  const firstPair = both.find((l) => l.some((w) => left.includes(w)) && l.some((w) => right.includes(w)))?.[0].y ?? Infinity
  const top = [...across, ...[...left, ...right].filter((w) => w.y > firstPair + 3)]
  return [top, left.filter((w) => !top.includes(w)), right.filter((w) => !top.includes(w))].flatMap((part) => (part.length ? column(part) : []))
}

export async function readResume(file: Blob): Promise<ResumeText> {
  if (file.size > MAX_BYTES) throw new Error('This file is too big. Choose a PDF under 10 MB.')
  const data = new Uint8Array(await file.arrayBuffer())
  if (!new TextDecoder('latin1').decode(data.slice(0, 1024)).includes('%PDF-')) throw new Error('This is not a PDF. In Word or Google Docs, use Download or Save as PDF first.')
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdfjs.getDocument({ data, verbosity: 0 })
  try {
    const doc = await task.promise.catch((e: Error) => {
      throw new Error(e.name === 'PasswordException' ? 'This PDF has a password. Save a copy without one and try again.' : 'We could not open this PDF. Try saving it again, or fill in the form.')
    })
    const out: ResumeText = { lines: [], links: [] }
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      const page = await doc.getPage(n)
      const content = await page.getTextContent()
      const words = content.items.flatMap((i): Word[] =>
        'str' in i && i.str.trim() ? [{ text: i.str, x: i.transform[4], y: i.transform[5], width: i.width, size: Math.hypot(i.transform[2], i.transform[3]) || 10 }] : [],
      )
      out.lines.push(...pageLines(words, page.getViewport({ scale: 1 }).width))
      for (const a of await page.getAnnotations()) if (typeof a.url === 'string') out.links.push(a.url)
    }
    if (out.lines.map((l) => l.text).join('').replace(/\s/g, '').length < 40) throw new Error('This PDF is a picture, so there is no text to read. Fill in the form instead.')
    out.links = [...new Set(out.links)]
    return out
  } finally {
    await task.destroy()
  }
}
