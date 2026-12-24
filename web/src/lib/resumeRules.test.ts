import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { parse } from 'yaml'
import { describe, expect, it, vi } from 'vitest'
import bankYaml from '../../../profile.example/projects.yaml?raw'
import template from '../../../profile.example/resume-template.tex?raw'
import type { Bank, BankEntry } from './byok'
import { tailorFor } from './makeResume'
import { headerFromTemplate, type Header } from './resumeHeader'
import { loadRules, NO_RULES, saveRules, SECTIONS, tidyRules, type ResumeRules } from './resumeRules'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })

const bank = parse(bankYaml) as Bank
const header = headerFromTemplate(template)!
const ai = { title: 'AI Engineer', company: 'X', text: 'Build RAG pipelines.\nRequirements\nPython, RAG, embeddings' }
const rules = (part: Partial<ResumeRules>): ResumeRules => ({ ...NO_RULES, ...part })
const make = (r: ResumeRules, b = bank, h: Header = header, t = '') => tailorFor(ai, b, t, h, null, r)

async function measure(bytes: Uint8Array) {
  const pdf = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise
  const items = (await (await pdf.getPage(1)).getTextContent()).items.filter((i) => 'str' in i).filter((i) => i.str.trim())
  return { pages: pdf.numPages, low: Math.min(...items.map((i) => i.transform[5])), right: Math.max(...items.map((i) => i.transform[4] + i.width)), text: items.map((i) => i.str).join(' ').replace(/\s+/g, ' ') }
}

const words = 'that does something quite specific for the people who use it every single day of the week '
const many = (n: number, bullets: number, size: number, job = false): BankEntry[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${job ? 'j' : 'p'}${i}`, ...(job ? { org: `Company ${i}`, role: 'Engineer', dates: '2020 -- 2021', include: i % 2 ? ('always' as const) : ('auto' as const) } : { title: `Project ${i}`, tagline: 'A made-up thing' }), tech: ['Python', 'RAG'], bullets: Array.from({ length: bullets }, (_, k) => `Built part ${k} of ${i} ${words.repeat(size)}`) }))
const BANKS: Record<string, Bank> = {
  'one project': { person: { name: 'A' }, projects: many(1, 1, 0) },
  normal: bank,
  'very long': { ...bank, summaries: [{ text: words.repeat(4) }], experience: many(12, 8, 3, true), projects: many(30, 8, 3), achievements: Array.from({ length: 30 }, (_, i) => ({ text: `Won ${i} ${words}`, include: i % 2 ? 'always' : undefined })), skills: Object.fromEntries(Array.from({ length: 12 }, (_, g) => [`Group ${g}`, Array.from({ length: 30 }, (_, k) => `Python tool ${g}-${k}`)])) },
  'long lines': { ...bank, projects: many(6, 6, 9) },
}
const RULES: Record<string, ResumeRules> = {
  none: NO_RULES,
  'no summary, projects first': rules({ hide: ['summary'], order: ['projects', 'experience', 'skills', 'education', 'achievements', 'summary'] }),
  'five always': rules({ always: ['p0', 'p3', 'p5', 'j1', 'taskboard'] }),
  'only projects': rules({ hide: ['summary', 'skills', 'education', 'experience', 'achievements'] }),
}

describe('always exactly one page, measured on the real PDF', () => {
  for (const [bn, b] of Object.entries(BANKS))
    for (const [rn, r] of Object.entries(RULES))
      it(`${bn} profile, rules: ${rn}`, async () => {
        const { pdf } = await make(r, b)
        const m = await measure(pdf.bytes)
        expect(m.pages).toBe(1)
        expect(m.low).toBeGreaterThan(20)
        expect(m.right).toBeLessThan(575)
        if (bn === 'very long' && rn !== 'only projects') expect(pdf.full).toBeGreaterThan(0.9)
      })
  it('says so when what is always wanted can never fit', async () => {
    const all = BANKS['very long'].projects!.map((p) => p.id)
    await expect(make(rules({ always: all }), BANKS['very long'])).rejects.toThrow(/Mark fewer/)
  })
})

describe('the rules', () => {
  it('put an entry on, keep one off, and add no words', async () => {
    const { pdf, result } = await make(rules({ always: ['taskboard', 'library'], never: ['askdocs'] }))
    const ids = [...pdf.content.experience, ...pdf.content.projects].map((x) => x.entry.id)
    expect(ids).toEqual(expect.arrayContaining(['taskboard', 'library']))
    expect(ids).not.toContain('askdocs')
    expect(pdf.content.projects[0].entry.id).toBe('taskboard')
    expect(JSON.stringify(result.content)).not.toContain('AskDocs')
    const own = [...bank.experience!, ...bank.projects!].flatMap((e) => e.bullets)
    for (const x of [...pdf.content.experience, ...pdf.content.projects]) for (const line of x.bullets) expect(own).toContain(line)
  })
  it('set the order and hide sections, in the PDF, its text and the LaTeX', async () => {
    const r = rules({ hide: ['summary', 'achievements'], order: ['skills', 'projects', 'experience', 'education', 'summary', 'achievements'] })
    const { pdf, result } = await make(r, bank, header, template)
    for (const text of [(await measure(pdf.bytes)).text, pdf.text, result.tex.slice(result.tex.indexOf('\\section*'))]) {
      const at = ['Technical Skills', 'Projects', 'Experience', 'Education'].map((s) => text.indexOf(s))
      expect(at.every((x) => x >= 0)).toBe(true)
      expect([...at].sort((a, b) => a - b)).toEqual(at)
      expect(text).not.toContain('Summary')
      expect(text).not.toContain('Achievements')
    }
    expect(result.tex.trimEnd().endsWith('\\end{document}')).toBe(true)
  })
  it('never puts a [note] on the page when there is no summary', async () => {
    const { pdf } = await make(NO_RULES, { ...bank, summaries: [] })
    expect(pdf.text).not.toMatch(/\[/)
  })
  it('say so when they leave nothing', async () => {
    await expect(make(rules({ never: [...bank.projects!, ...bank.experience!].map((e) => e.id) }))).rejects.toThrow(/Allow at least one/)
  })
  it('are kept, and damaged ones are repaired', () => {
    saveRules(rules({ always: ['a'], never: ['b'] }))
    expect(loadRules()).toMatchObject({ always: ['a'], never: ['b'] })
    expect(tidyRules({ always: ['a', 5], never: ['a'], order: ['projects', 'evil'], hide: 'x' })).toEqual({ always: [], never: ['a'], order: ['projects', ...SECTIONS.filter((s) => s !== 'projects')], hide: [] })
    store.set('jobscoop:resume-rules', '{broken')
    expect(loadRules()).toEqual(NO_RULES)
  })
})
