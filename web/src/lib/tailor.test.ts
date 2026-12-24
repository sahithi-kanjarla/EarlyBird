import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import bankYaml from '../../../profile.example/projects.yaml?raw'
import template from '../../../profile.example/resume-template.tex?raw'
import { check, renderTex, tailorByok, type Bank } from './byok'
import { escapeTex, unsupported, invented, noDashes, numbersIn, splitTemplate } from './tailor'

const bank = parse(bankYaml) as Bank
const JD = 'AI Engineer. Build RAG pipelines in Python with embeddings. Requirements: Python, RAG, Kubernetes. 2+ years of experience.'

const answer = {
  summary: 'CS graduate who builds RAG search: answered 82% of test questions correctly.',
  skills: [
    { group: 'AI', items: ['RAG', 'Embeddings', 'Kubernetes'] },
    { group: 'Languages', items: ['Python'] },
  ],
  experience: [],
  projects: [
    {
      id: 'askdocs',
      bullets: [
        { from: 0, text: 'Built a RAG search over 1,200 pages of course notes, with cited sources.' },
        { from: 1, text: 'Evaluated on 500 questions with 99% accuracy.' },
      ],
    },
    { id: 'evalkit', bullets: [{ from: 0, text: 'Ran 40 prompt test cases on every change — and reported regressions.' }] },
    { id: 'made-up', bullets: [{ from: 0, text: 'x' }] },
  ],
  achievements: [1, 99],
  why: 'RAG and evaluation match the role.',
  cover_letter: 'Dear [name], I built a RAG search over 1,200 pages.',
  email: 'Hi [name], I have 5 years of Kubernetes experience.',
  linkedin: 'Hi [name], I build RAG search. Would love to connect.',
}

describe('fact checks', () => {
  it('refuses names and bigger claims in resume lines', () => {
    const src = 'Built a RAG search over 1,200 pages with FastAPI'
    expect(unsupported('Built RAG search with FastAPI over 1,200 pages', src)).toEqual([])
    expect(unsupported('Led a team that built a RAG search', src)).toEqual(['claim: leading people'])
    expect(unsupported('Built a RAG search for Stripe', src)).toEqual(['name stripe'])
  })
  it('finds invented numbers and skills', () => {
    expect(invented('over 1200 pages', 'over 1,200 pages')).toEqual([])
    expect(invented('5,000 users on Kubernetes', 'RAG search over 1,200 pages')).toEqual(['number 5000', 'skill Kubernetes'])
    expect([...numbersIn('82% and 1,200')]).toEqual(['82', '1200'])
  })

  it('removes dashes and escapes LaTeX', () => {
    expect(noDashes('fast — 10–20 users')).toBe('fast, 10 to 20 users')
    expect(escapeTex('R&D 50% **#1** a_b')).toBe('R\\&D 50\\% \\textbf{\\#1} a\\_b')
  })

  it('splits the template at the first real \\section*', () => {
    const [head, tail] = splitTemplate(template)
    expect(head).toContain('\\newcommand{\\entry}')
    expect(head).not.toContain('This section and everything')
    expect(tail.trim()).toBe('\\end{document}')
  })
})

describe('bring your own key', () => {
  it('keeps only what the bank supports', () => {
    const c = check(bank, answer, JD)
    const askdocs = c.projects.find((p) => p.entry.id === 'askdocs')!
    expect(askdocs.bullets[0]).toContain('1,200 pages')
    expect(askdocs.bullets[1]).toBe(bank.projects![0].bullets[1]) // 500 / 99% were invented
    expect(c.projects.find((p) => p.entry.id === 'evalkit')!.bullets[0]).not.toMatch(/[—–]/)
    expect(c.projects.some((p) => p.entry.id === 'made-up')).toBe(false)
    expect(c.experience.map((e) => e.entry.id)).toEqual(['acme']) // "always" entry added back
    expect(c.skills.flatMap(([, items]) => items)).not.toContain('Kubernetes')
    expect(c.gaps).toContain('Kubernetes')
    expect(c.gaps).toContain('2+ years of experience')
    expect(c.refused.some((r) => r.includes('number 500'))).toBe(true)
  })

  it('writes a .tex in the template and fact-checks the drafts', async () => {
    const fetcher = (async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }))) as typeof fetch
    const r = await tailorByok({ title: 'AI Engineer', company: 'Examplecorp', text: JD }, bank, template, { baseUrl: 'https://llm.test/v1', model: 'm', apiKey: 'k' }, fetcher)
    expect(r.tex.startsWith(splitTemplate(template)[0])).toBe(true)
    expect(r.tex).toContain('\\section*{Projects}')
    expect(r.tex).toContain('\\textbf{AskDocs -- RAG Search over Course Notes}')
    expect(r.cover_letter).toContain('1,200 pages')
    expect(r.email).toMatch(/^\[email/) // "5 years of Kubernetes" was refused
    expect(r.notes).toHaveLength(3)
    expect(r.notes[2]).toContain('Kubernetes')
  })

  it('renders achievements that always show', () => {
    const tex = renderTex(template, bank, check(bank, { ...answer, achievements: [] }, JD))
    expect(tex).toContain('\\textbf{Lead}, campus coding club')
  })
})
