import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import bankYaml from '../../../profile.example/projects.yaml?raw'
import template from '../../../profile.example/resume-template.tex?raw'
import type { Bank, BankEntry } from './byok'
import { makeResume } from './makeResume'
import { lineKind, review } from './review'
import { hasEmail, headerFromProfile, headerFromTemplate, type Header } from './resumeHeader'
import { letterPdf, printable } from './resumePdf'
import { tailorRules } from './tailorRules'

const bank = parse(bankYaml) as Bank
const ai = { title: 'AI Engineer', company: 'Examplecorp', text: 'Build RAG pipelines.\nRequirements\nPython, RAG, embeddings, Kubernetes\n3+ years of experience' }
const web = { title: 'Full-Stack Engineer', company: 'Webco', text: 'Own our web app.\nRequirements\nReact, TypeScript, Next.js, Node.js, PostgreSQL' }
const header = headerFromTemplate(template)!

async function read(bytes: Uint8Array) {
  const pdf = await getDocument({ data: bytes.slice(), useSystemFonts: false, verbosity: 0 }).promise
  const page = await pdf.getPage(1)
  const items = (await page.getTextContent()).items.filter((i) => 'str' in i)
  return { pages: pdf.numPages, text: items.map((i) => i.str + (i.hasEOL ? '\n' : '')).join(''), items, view: page.view, links: (await page.getAnnotations()).map((a) => a.url as string) }
}
const make = (job: typeof ai, b: Bank, h: Header = header) => makeResume(job, b, h, tailorRules(job, b, ''))

const entry = (id: string, n: number, long: boolean): BankEntry => ({
  id, title: `Project ${id}`, tagline: 'A made-up thing with quite a long tagline', tech: ['Python', 'RAG', 'React'], fits: ['RAG'], links: { github: `https://example.com/${id}` },
  bullets: Array.from({ length: n }, (_, i) => `Built part ${i} of ${id} in Python${long ? ' with many more words that explain what it did, for whom, and why it mattered to the people using it every day of the week' : ''}.`),
})
const huge: Bank = {
  ...bank,
  experience: Array.from({ length: 9 }, (_, i) => ({ ...entry(`job${i}`, 6, true), title: undefined, org: `Company ${i}`, role: 'Engineer', dates: '2020 -- 2021', include: 'always' as const })),
  projects: Array.from({ length: 20 }, (_, i) => entry(`p${i}`, 6, true)),
  achievements: Array.from({ length: 12 }, (_, i) => ({ text: `Achievement ${i}`, include: 'always' })),
}
const sparse: Bank = { person: { name: 'Alex Example' }, projects: [entry('only', 1, false)] }

describe('the resume PDF', () => {
  it('opens up a page that is not full, and stays tight when it is', async () => {
    const two: Bank = { ...bank, experience: [], achievements: [], projects: [entry('a', 3, true), entry('b', 3, true)] }
    const items = async (b: Bank) => (await read((await make(ai, b)).bytes)).items.filter((i) => i.str.trim())
    const tallest = (all: Awaited<ReturnType<typeof items>>) => Math.max(...all.filter((i) => i.str.includes('Built part')).map((i) => i.height as number))
    const [open, tight] = [tallest(await items(two)), await items(huge)]
    expect(open).toBeGreaterThan(10.5)
    expect(open).toBeLessThanOrEqual(11.01)
    expect(tallest(tight)).toBeLessThan(10.3)
    expect(Math.min(...tight.map((i) => i.transform[5] as number))).toBeLessThan(60)
  }, 20_000)
  it.each([['example, AI', ai, bank], ['example, web', web, bank], ['huge', ai, huge], ['sparse', web, sparse]] as const)('%s: exactly one page, nothing outside it', async (_n, job, b) => {
    const r = await make(job, b)
    const got = await read(r.bytes)
    expect(got.pages).toBe(1)
    const [, , w, h] = got.view
    for (const i of got.items) {
      if (!i.str.trim()) continue
      const [x, y] = [i.transform[4], i.transform[5]]
      expect(x).toBeGreaterThan(20)
      expect(x + i.width).toBeLessThan(w - 20)
      expect(y).toBeGreaterThan(20)
      expect(y).toBeLessThan(h - 20)
    }
    if (b === huge) expect(r.full).toBeGreaterThan(0.9)
    if (b === sparse) expect(r.short).toContain('Your profile fills about')
  })

  it('holds the name, contact links and every chosen line as real text', async () => {
    const r = await make(ai, bank)
    const { text, links } = await read(r.bytes)
    const flat = text.replace(/\s+/g, ' ')
    for (const s of ['Alex Example', 'alex@example.com', 'Summary', 'Technical Skills', 'AskDocs', ...r.content.projects.flatMap((p) => p.bullets.map((b) => b.replace(/\*\*/g, '')))]) expect(flat).toContain(s)
    expect(links).toContain('mailto:alex@example.com')
    expect(links).toContain('https://github.com/example/askdocs')
  })

  it('says which characters it cannot show, and never drops them quietly', async () => {
    const r = await make(web, { ...bank, summaries: [{ text: 'Raised ₹5 lakh, José, naïve → better, हैदराबाद' }] })
    expect(r.lost.length).toBeGreaterThan(0)
    expect((await read(r.bytes)).text).toContain('Raised Rs. 5 lakh, José, naïve -> better')
    expect((await make(web, bank)).lost).toEqual([])
    expect(printable('2022 -- 2026, 4--5', new Set([...'0123456789- ,'].map((c) => c.codePointAt(0)!)), new Set())).toBe('2022-2026, 4-5')
  })

  it('refuses a header and summary that can never fit', async () => {
    await expect(make(web, { ...bank, summaries: [{ text: 'word '.repeat(4000) }] })).rejects.toThrow(/longer than one page/)
  })

  it('makes a one-page letter, or says it is too long', async () => {
    expect((await read(await letterPdf('A', 'Dear team,\n\nHello.'))).text).toContain('Dear team,')
    await expect(letterPdf('A', 'word '.repeat(4000))).rejects.toThrow(/longer/)
  })
})

describe('the header', () => {
  it('is read from the LaTeX template', () => {
    expect(header.name).toBe('Alex Example')
    expect(header.lines.flat().find((b) => b.url === 'https://github.com/example')?.text).toBe('github.com/example')
    expect(hasEmail(header)).toBe(true)
  })
  it('copes with other commands', () => {
    const h = headerFromTemplate('\\begin{document}\n% note\n\\begin{center}{\\Huge \\scshape Asha \\& Co}\\\\ \\vspace{2pt}\n\\small \\faPhone\\ +91 90000 00000 $|$ \\href{mailto:a@example.com}{\\underline{a@example.com}}\\end{center}\n\\section*{X}')!
    expect(h.name).toBe('Asha & Co')
    expect(h.lines[0].map((b) => b.text).join('')).toBe('+91 90000 00000 | a@example.com')
  })
  it('without a template uses only what the user gave', () => {
    const h = headerFromProfile(bank, null, { email: 'a@example.com', phone: '' })
    expect(h).toEqual({ name: 'Alex Example', lines: [[{ text: 'a@example.com', url: 'mailto:a@example.com' }]] })
    expect(hasEmail(headerFromProfile(bank, null, { email: '', phone: '1' }))).toBe(false)
  })
})

describe('the review', () => {
  it('shows every line of the user next to what is used', async () => {
    const r = await make(ai, bank)
    const v = review(bank, r.content)
    const own = [...(bank.experience ?? []), ...(bank.projects ?? [])].flatMap((e) => e.bullets)
    const seen = [...v.used, ...v.leftOut].flatMap((g) => g.lines)
    for (const b of own) expect(seen.some((l) => l.mine === b)).toBe(true)
    // Without AI nothing is reworded except how a skill is spelled and which are shown.
    expect(v.used.filter((g) => g.title !== 'Skills').flatMap((g) => g.lines).every((l) => lineKind(l) !== 'reworded')).toBe(true)
  })
  it('keeps reworded AI lines next to the line they came from, also after filling the page', async () => {
    const t = tailorRules(ai, bank, '')
    const e = bank.projects![0]
    t.content = { ...t.content!, projects: [{ entry: e, bullets: ['Made a RAG search'], from: [0] }] }
    const v = review(bank, (await makeResume(ai, bank, header, t)).content)
    const g = v.used.find((x) => x.title === e.title)!
    expect(g.lines[0]).toEqual({ mine: e.bullets[0], now: 'Made a RAG search' })
    expect(g.lines.slice(1).every((l) => l.now === '' || l.now === l.mine)).toBe(true)
  })
})
