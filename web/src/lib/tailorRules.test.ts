import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import bankYaml from '../../../profile.example/projects.yaml?raw'
import template from '../../../profile.example/resume-template.tex?raw'
import { bankFacts, type Bank } from './byok'
import { invented } from './tailor'
import { readJd, tailorRules, termRe } from './tailorRules'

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
  it('cuts the weakest lines when it would not fit a page', () => {
    const big: Bank = { ...bank, experience: Array.from({ length: 6 }, (_, i) => ({ id: `e${i}`, org: `Org ${i}`, role: 'Dev', include: 'always' as const, bullets: Array(4).fill('Built a thing with React that is described at some length so that it takes up a line and a half on the printed page of a resume.') })) }
    expect(tailorRules(web, big, template).cut!.length).toBeGreaterThan(3)
  })
})
