import { describe, expect, it, vi } from 'vitest'
import oneColumn from '../../test-files/resume-one-column.pdf?url'
import twoColumns from '../../test-files/resume-two-columns.pdf?url'
import bankYaml from '../../../profile.example/projects.yaml?raw'
import type { Bank } from './byok'
import { EMPTY_PROFILE } from './profile'
import { bankFrom, draftFrom, draftFromSaved, emptyDraft, emptyEntry, headingOf, problems, profileFrom, splitList } from './resumeDraft'
import { readResume } from './resumeText'
import { tailorRules } from './tailorRules'

vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', () => ({ default: new URL('../../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).href }))
// @ts-expect-error node only, in tests
const { readFileSync } = await import('node:fs')
const pdf = (url: string) => new Blob([readFileSync(new URL(`../..${url}`, import.meta.url))])
const NONE = { email: '', phone: '' }

describe('reading a resume PDF', () => {
  it('reads a one-column resume whose bullets are drawings', async () => {
    const d = draftFrom(await readResume(pdf(oneColumn)))
    expect(d).toMatchObject({ name: 'Meera Sample', email: 'meera@example.com', phone: '+91 90000 00000', city: 'Pune', year: '2026' })
    expect(d.links).toEqual(['https://github.com/meera-sample', 'https://www.linkedin.com/in/meera-sample'])
    expect(d.education.map((e) => e.detail)).toEqual(['CGPA: 8.4/10', '91.2%'])
    expect(d.experience).toHaveLength(1)
    expect(d.experience[0]).toMatchObject({ title: 'Software Engineering Intern', org: 'Acme Fictional Pvt. Ltd.', location: 'Pune, India' })
    expect(d.experience[0].bullets).toHaveLength(2)
    expect(d.projects.map((p) => [p.title, p.tech])).toEqual([['AskDocs', ['Python', 'FastAPI', 'Docker']], ['TaskBoard', ['Node.js', 'React']]])
    expect(d.skills.map((g) => g.group)).toEqual(['Languages', 'Web', 'Cloud & Tools'])
    expect(d.left).toEqual(['POSITIONS OF RESPONSIBILITY', 'Coordinator, Coding Club.'])
  })
  it('reads a two-column resume column by column', async () => {
    const d = draftFrom(await readResume(pdf(twoColumns)))
    expect(d).toMatchObject({ name: 'Ravi Placeholder', city: 'Hyderabad', year: '2024' })
    expect(d.skills).toEqual([{ group: 'Skills', items: ['Python', 'JavaScript', 'Excel', 'Power BI', 'SQL'] }])
    expect(d.experience.map((e) => [e.title, e.org, e.dates])).toEqual([['Data Analyst', 'Northwind Example', 'Jun 2024 - Present'], ['Intern', 'Contoso Sample', 'Jan 2024 - May 2024']])
    expect(d.left).toEqual(['LANGUAGES', 'English', 'Telugu', 'Hindi'])
  })
  it('invents nothing: every value is in the PDF', async () => {
    for (const f of [oneColumn, twoColumns]) {
      const t = await readResume(pdf(f))
      const all = `${t.lines.map((l) => l.text).join(' ')} ${t.links.join(' ')} Skills`.replace(/\s+/g, '')
      const values: string[] = []
      JSON.stringify(draftFrom(t), (_, v) => (typeof v === 'string' && values.push(v), v))
      for (const v of values) expect(all).toContain(v.replace(/\s+/g, '').replace(/^https:\/\/(?=github\.com\/ravi)/, ''))
    }
  })
  it('says what to do with a file it cannot read', async () => {
    await expect(readResume(new Blob(['hello']))).rejects.toThrow(/not a PDF/)
    await expect(readResume(new Blob(['%PDF-1.4 broken']))).rejects.toThrow(/could not open/)
    await expect(readResume({ size: 11_000_000 } as Blob)).rejects.toThrow(/too big/)
  })
  it('marks what it is not sure about', () => {
    const lines = ['Asha Example', 'Experience', 'Northwind', 'Did things for people'].map((text) => ({ text, indent: 0 }))
    expect(draftFrom({ lines, links: [] }).experience[0].unsure).toBe(true)
  })
  it('knows headings and lists', () => {
    expect(headingOf('TECHNICAL SKILLS:')).toBe('skills')
    expect(headingOf('Work Experience')).toBe('experience')
    expect(headingOf('I have experience in React and Node')).toBeNull()
    expect(splitList('AWS (S3, EC2), Docker | Git')).toEqual(['AWS (S3, EC2)', 'Docker', 'Git'])
  })
})

describe('the form', () => {
  it('needs a name and one thing the person did', () => {
    expect(problems(emptyDraft())).toHaveLength(2)
    const d = { ...emptyDraft(), name: 'Asha', projects: [{ ...emptyEntry(), title: 'Bus tracker', bullets: ['Made it'] }] }
    expect(problems(d)).toEqual([])
    expect(problems({ ...d, year: '26', email: 'nope', links: ['javascript:alert(1)'] })).toHaveLength(3)
  })
  it('makes a bank that tailoring can use, with no AI', () => {
    const bank = bankFrom({ ...emptyDraft(), name: 'Asha', skills: [{ group: 'Skills', items: ['React'] }], projects: [{ ...emptyEntry(), title: 'Bus tracker', bullets: ['Built it in React', ''] }, { ...emptyEntry(), title: 'Bus tracker', bullets: ['Again'] }] }, null)
    expect(bank.projects!.map((p) => p.id)).toEqual(['bus-tracker', 'bus-tracker-2'])
    const r = tailorRules({ title: 'Frontend Engineer', company: 'Acme', text: 'We use React.' }, bank, '')
    expect(r.projects).toContain('Bus tracker')
    expect(r.cover_letter).toContain('Asha')
  })
  it('keeps what it does not show: tags, notes and which jobs are always used', async () => {
    const { parse } = await import('yaml')
    const old = parse(bankYaml) as Bank
    const again = bankFrom(draftFromSaved(old, null, NONE), old)
    for (const [i, p] of old.projects!.entries()) expect(again.projects![i]).toMatchObject(p)
    expect(again.experience!.map((e) => e.include)).toEqual(old.experience!.map((e) => e.include))
    expect(again.summaries).toEqual(old.summaries)
    expect(again.achievements).toEqual(old.achievements)
    expect(again.skills).toEqual(old.skills)
  })
  it('adds to the profile and takes nothing away', () => {
    const p = { ...EMPTY_PROFILE, skills: ['Excel'], grad_year: 2025, home_city: 'Pune' }
    const out = profileFrom({ ...emptyDraft(), name: 'Asha', year: '2026', skills: [{ group: 'S', items: ['excel', 'Python'] }], links: ['github.com/asha'] }, p)
    expect(out).toMatchObject({ skills: ['Excel', 'Python'], grad_year: 2026, home_city: 'Pune', links: { github: 'https://github.com/asha' } })
  })
})
