import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import bankYaml from '../../../profile.example/projects.yaml?raw'
import template from '../../../profile.example/resume-template.tex?raw'
import { bankFacts, type Bank } from './byok'
import { pageSize } from './onePage'
import { invented } from './tailor'
import { asJobSays, readJd, tailorRules, termRe } from './tailorRules'

const bank = parse(bankYaml) as Bank
const ai = { title: 'AI Engineer', company: 'Examplecorp', text: 'Build RAG pipelines.\nRequirements\nPython, RAG, embeddings, Kubernetes\n3+ years of experience' }
const web = { title: 'Full-Stack Engineer', company: 'Webco', text: 'Own our web app.\nRequirements\nReact, TypeScript, Next.js, Node.js, PostgreSQL' }

describe('tailoring with no AI', () => {
  it('picks different projects for different jobs', () => {
    expect(tailorRules(ai, bank, template).projects[0]).toBe('AskDocs')
    expect(['ShopFront', 'TaskBoard']).toContain(tailorRules(web, bank, template).projects[0])
  })
  it('uses only the bank and lists what is missing', () => {
    const r = tailorRules(ai, bank, template)
    const body = r.tex.slice(r.tex.indexOf('\\section*{Summary}'))
    expect(invented(body.replace(/\\(section|link|entry|textbf|textit|item|hfill|begin|end)/g, ' '), `${bankFacts(bank)} ${JSON.stringify(bank)}`)).toEqual([])
    expect(r.gaps).toEqual(['Kubernetes', '3+ years of experience'])
    expect(r.cover_letter).toContain('[hook:')
    expect(r.tex).toContain('\\end{document}')
  })
  it('reads must-haves from headings and matches words loosely', () => {
    expect(readJd(web.title, web.text, bank).must).toContain('React')
    expect(termRe('full stack').test('Full-Stack Engineer')).toBe(true)
    expect(termRe('multi-agent').test('multi agents')).toBe(true)
  })
})

describe('one full page', () => {
  const line = (n: number) => `Built service number ${n} in React that is described at some length so that it takes up a line and a half on the printed page of a resume.`
  const long: Bank = { ...bank, experience: Array.from({ length: 9 }, (_, i) => ({ id: `e${i}`, org: `Org ${i}`, role: 'Dev', include: 'always' as const, bullets: [0, 1, 2, 3, 4].map((n) => line(10 * i + n)) })) }
  const sparse: Bank = { ...bank, experience: [], achievements: [], projects: bank.projects!.slice(0, 1), skills: { Languages: ['Python', 'SQL'] } }
  const bullets = (tex: string) => [...tex.matchAll(/\\item (.*)/g)].map((m) => m[1])

  it('cuts a very long profile down to one page and keeps it full', () => {
    for (const job of [ai, web]) {
      const r = tailorRules(job, long, template)
      expect(r.cut!.length).toBeGreaterThan(10)
      expect(r.full).toBeLessThanOrEqual(1)
      expect(r.full).toBeGreaterThan(0.85)
      expect(r.short).toBe('')
    }
  })
  it('fills the page with other real projects instead of leaving it half empty', () => {
    const r = tailorRules(ai, bank, template)
    expect(r.projects[0]).toBe('AskDocs') // the best match still comes first
    expect(r.projects.length).toBeGreaterThanOrEqual(4)
    expect(r.full).toBeGreaterThan(0.7)
  })
  it('says so when there is too little, and never repeats or pads', () => {
    const r = tailorRules(ai, sparse, template)
    expect(r.short).toMatch(/fills about \d+% of the page/)
    const lines = bullets(r.tex)
    expect(new Set(lines).size).toBe(lines.length)
    expect(lines.length).toBe(sparse.projects![0].bullets.length)
  })
  it("reads the template's own paper, margins and font size", () => {
    const big = pageSize('\\documentclass[12pt,letterpaper]{article}\n\\usepackage[margin=1in]{geometry}')
    const small = pageSize(template)
    expect(small.lines).toBeCloseTo(65, 0)
    expect(big.lines).toBeLessThan(50)
    expect(big.chars).toBeLessThan(95)
  })
  it('never shows a tool the user did not name', () => {
    expect(asJobSays('Postgres', 'PostgreSQL')).toBe('PostgreSQL')
    expect(asJobSays('React', 'React.js')).toBe('React.js')
    expect(asJobSays('Vector databases', 'Pinecone')).toBe('Vector databases')
    expect(asJobSays('Playwright', 'Selenium')).toBe('Playwright')
    const r = tailorRules({ ...ai, text: 'Requirements\nPython, Pinecone, GPT-4' }, bank, template)
    expect(r.tex).not.toMatch(/Pinecone|GPT-4/)
  })
})
