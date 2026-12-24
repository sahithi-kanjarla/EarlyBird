import { describe, expect, it, vi } from 'vitest'
import oneColumn from '../../test-files/resume-one-column.pdf?url'
import twoColumns from '../../test-files/resume-two-columns.pdf?url'
import bankYaml from '../../../profile.example/projects.yaml?raw'
import type { Bank } from './byok'
import { EMPTY_PROFILE } from './profile'
import { bankFrom, draftFrom, draftFromSaved, emptyDraft, emptyEntry, headingOf, onTopOf, problems, profileFrom, splitList } from './resumeDraft'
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
  it('changes nothing in the saved facts when nothing was edited', () => {
    const old = {
      person: { name: 'Asha' },
      education: [{ degree: 'B.Tech', school: 'X', dates: 2026 as unknown as string, extra: 1 }],
      projects: [{ id: 'p', title: 'P', dates: 2024 as unknown as string, links: { live: 'p.example.com', github: 'https://github.com/a/p' }, bullets: ['Did a thing\n'], note: 'n' }],
      experience: [{ id: 'j', role: 'Intern', org: 'Acme', dates: '2022 -- 2023', location: 'Pune', when: ['PHP'], bullets: ['One\ntwo'] }],
      achievements: [{ text: 'Won a prize\n', include: 'always', tags: ['AI'] }],
      summaries: [{ text: 'Line one\nline two\n', fits: ['web'] }],
      skills: { A: ['X'] },
    } as unknown as Bank
    const again = bankFrom(draftFromSaved(old, null, NONE), old)
    expect(again).toMatchObject(old)
    expect(again.projects![0].links).toEqual(old.projects![0].links)
  })
  it('keeps the tags of a text whose words were corrected, and the links it does not show', () => {
    const old = { projects: [{ id: 'p', title: 'P', links: { live: 'https://a.example', github: 'https://github.com/a/p' }, bullets: ['b'] }], achievements: [{ text: 'Wonn', include: 'always' }, { text: 'Two' }] } as Bank
    const d = draftFromSaved(old, null, NONE)
    d.achievements[0] = 'Won'
    d.projects[0].link = 'https://b.example'
    const out = bankFrom(d, old)
    expect(out.achievements).toEqual([{ text: 'Won', include: 'always' }, { text: 'Two' }])
    expect(out.projects![0].links).toEqual({ live: 'https://b.example', github: 'https://github.com/a/p' })
  })
  it('joins skill groups with the same name', () => {
    expect(bankFrom({ ...emptyDraft(), skills: [{ group: 'Skills', items: ['Python'] }, { group: ' ', items: ['React', 'Python'] }] }, null).skills).toEqual({ Skills: ['Python', 'React'] })
  })
  it('a newer PDF keeps what it does not have', () => {
    const old = { projects: [{ id: 'ask', title: 'AskDocs', fits: ['RAG'], note: 'n', links: { github: 'https://github.com/a/ask' }, tech: ['Python'], bullets: ['old'] }], achievements: [{ text: 'Prize', include: 'always' }] } as Bank
    const pdf = { ...emptyDraft(), name: 'Asha', projects: [{ ...emptyEntry(), title: 'AskDocs', bullets: ['new'] }] }
    const d = onTopOf(pdf, draftFromSaved(old, { ...EMPTY_PROFILE, links: { github: 'https://github.com/a' } }, { email: 'a@example.com', phone: '1' }))
    expect(d).toMatchObject({ email: 'a@example.com', phone: '1', links: ['https://github.com/a'] })
    expect(bankFrom(d, old)).toMatchObject({ projects: [{ id: 'ask', fits: ['RAG'], note: 'n', tech: ['Python'], bullets: ['new'] }], achievements: old.achievements })
  })
  it('takes a hidden link only when it names exactly this project', () => {
    const lines = ['Asha Example', 'Projects', 'Chat\t2024', '• Made it'].map((text) => ({ text, indent: 0 }))
    const link = (l: string) => draftFrom({ lines, links: [l] }).projects[0].link
    expect(link('https://github.com/x/whatsapp-chat-bot')).toBe('')
    expect(link('https://github.com/x/chat')).toBe('https://github.com/x/chat')
  })
  it('is not slowed down by a strange file', () => {
    const start = Date.now()
    for (const text of ['a.'.repeat(100_000), '1-'.repeat(100_000), ' ,'.repeat(100_000), 'a@'.repeat(100_000)]) draftFrom({ lines: ['Projects', text, 'Skills', text].map((t) => ({ text: t, indent: 0 })), links: [] })
    expect(Date.now() - start).toBeLessThan(2000)
  })
})
