import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from 'yaml'
import bankYaml from '../../../profile.example/projects.yaml?raw'
import { handOver } from './apply'
import { draftForm, watchedForms, type DraftState } from './autoDrafts'
import type { Bank } from './byok'
import { DRAFT_SYSTEM, draftAnswer, fitForForm, robotic } from './drafts'
import { courseDates, helperDetails } from './helperDetails'
import { emptyDraft, tips } from './resumeDraft'
import { putMade } from './vault'

const bank = parse(bankYaml) as Bank
const ID = 'lever:acme:abc-1'
const storage = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}
const settings = { baseUrl: 'https://llm.test/v1', model: 'm', apiKey: 'sk-secret' }
type Msg = { type: string; answers?: { question: string; answer: string }[]; details?: Record<string, string> }
function helper(reply: (m: Msg) => unknown) {
  const got: Msg[] = []
  vi.stubGlobal('chrome', { runtime: { sendMessage: (_: string, m: Msg, done: (r: unknown) => void) => { got.push(m); done(reply(m)) } } })
  return got
}
const llm = (...drafts: string[]) => {
  let i = 0
  return vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ draft: drafts[Math.min(i++, drafts.length - 1)] }) } }] }))) as unknown as typeof fetch & ReturnType<typeof vi.fn>
}
const open = (...questions: string[]) => (m: Msg) => (m.type === 'questions' ? { ok: true, open: { id: ID, title: 'Engineer', company: 'Acme', questions } } : m.type === 'hello' ? { ok: true, version: '0.3.0', ready: true } : { ok: true })

beforeEach(async () => {
  vi.stubGlobal('localStorage', storage())
  vi.stubGlobal('sessionStorage', storage())
  localStorage.setItem('jobscoop.bank', JSON.stringify(bank))
  sessionStorage.setItem('jobscoop.byok', JSON.stringify(settings))
  await putMade({ id: ID, title: 'Engineer', company: 'Acme', applyUrl: 'https://jobs.lever.co/acme/abc-1', description: 'You will build Atlas, our search. Kubernetes needed.', resume: null, letter: '', answers: [], tailored: true, appliedAt: '2026-12-24T10:00:00Z', updatedAt: '2026-12-24T10:00:00Z', state: 'ready' })
})

describe('answers written on the form', () => {
  it('go to the helper as drafts, once, without the key', async () => {
    const got = helper(open('Why Acme?'))
    const said: DraftState[] = []
    const tried = new Set<string>()
    const f = llm('I built a RAG search with FastAPI, so Atlas is the kind of work I want to do next.')
    await draftForm(ID, tried, (s) => said.push(s), f)
    await draftForm(ID, tried, (s) => said.push(s), f)
    expect(got.filter((m) => m.type === 'drafts')).toEqual([{ v: 1, type: 'drafts', id: ID, answers: [{ question: 'Why Acme?', answer: 'I built a RAG search with FastAPI, so Atlas is the kind of work I want to do next.' }] }])
    expect(f).toHaveBeenCalledTimes(1)
    expect(said.map((s) => s.kind)).toEqual(['writing', 'done'])
    expect(JSON.stringify(got)).not.toContain('sk-secret')
  })
  it('stay off the form when they claim more than the profile, or miss something', async () => {
    const got = helper(open('Why Acme?', 'Tell us about a hard bug'))
    const said: DraftState[] = []
    await draftForm(ID, new Set(), (s) => said.push(s), llm('I led 12 people and know Kubernetes.', 'I led 12 people and know Kubernetes.', '[needs you: a bug you fixed]'))
    expect(got.some((m) => m.type === 'drafts')).toBe(false)
    expect(said.at(-1)).toMatchObject({ kind: 'you', count: 2 })
  })
  it('wait for AI to be turned on, then get written', async () => {
    helper(open('Why Acme?'))
    sessionStorage.removeItem('jobscoop.byok')
    const said: DraftState[] = []
    const tried = new Set<string>()
    await draftForm(ID, tried, (s) => said.push(s))
    expect(said.map((s) => s.kind)).toEqual(['setup'])
    expect(tried.size).toBe(0)
  })
  it('say when the helper is too old or the AI refuses', async () => {
    const said: DraftState[] = []
    helper((m) => (m.type === 'drafts' ? { ok: false, error: 'unknown message' } : open('Why Acme?')(m)))
    await draftForm(ID, new Set(), (s) => said.push(s), llm('I built a RAG search.'))
    expect(said.at(-1)!.error).toMatch(/older version/)
    await draftForm(ID, new Set(), (s) => said.push(s), (async () => new Response('', { status: 429 })) as typeof fetch)
    expect(said.at(-1)).toMatchObject({ kind: 'error', count: 0 })
  })
})

describe('a human voice', () => {
  const job = { title: 'Engineer', company: 'Acme', text: '' }
  it('is asked for, and asked again when the answer sounds like a machine', async () => {
    expect(DRAFT_SYSTEM).toMatch(/passionate/)
    const f = llm('I am passionate about robust, cutting-edge search.', 'I built a RAG search and it answers most questions correctly.')
    const d = await draftAnswer('Why?', job, bank, settings, f)
    expect(d.text).toMatch(/^I built/)
    expect(fitForForm(d)).toBe(true)
    expect(JSON.parse(JSON.parse(f.mock.calls[1][1].body).messages[1].content).fix.join()).toMatch(/passionate/)
    expect(robotic('We align on a journey')).toEqual(['align', 'journey'])
  })
})

describe('details for the helper', () => {
  const header = { name: 'Alex Example', lines: [[{ text: '+91 90000 00000' }, { text: ' | ' }, { text: 'alex@example.com', url: 'mailto:alex@example.com' }, { text: 'GitHub', url: 'https://github.com/alex' }]] }
  it('come from the resume, with the months of the course', () => {
    const mine = { ...bank, education: [{ degree: 'Class XII', dates: '2022' }, { degree: 'B.Tech in Computer Science', school: 'Example Institute', dates: 'Aug 2022 -- June 2026', detail: 'CGPA: **8.4/10**' }] }
    expect(helperDetails(mine, null, header)).toMatchObject({ firstName: 'Alex', lastName: 'Example', email: 'alex@example.com', phone: '+91 90000 00000', github: 'https://github.com/alex', college: 'Example Institute', degree: 'B.Tech', fieldOfStudy: 'Computer Science', eduStart: 'Aug 2022', eduEnd: 'June 2026', gradYear: '2026', cgpa: '8.4/10' })
  })
  it('never guess a month', () => {
    expect(courseDates('2022 - 2026')).toEqual({ start: '', end: '' })
    expect(courseDates('08/2022 - 06/2026')).toEqual({ start: '08/2022', end: '06/2026' })
    expect(helperDetails(bank, null, null)).not.toHaveProperty('eduStart')
  })
  it('go with the resume, and the form is watched for questions', async () => {
    const got = helper(open())
    await handOver({ job: { id: ID, title: 'Engineer', company: 'Acme', applyUrl: 'https://jobs.lever.co/acme/abc-1' }, description: 'JD', pdf: new TextEncoder().encode('%PDF-1.4'), name: 'Alex', letter: '' })
    expect(got.map((m) => m.type)).toEqual(['hello', 'profile', 'job'])
    expect(watchedForms()).toEqual([ID])
  })
  it('come with advice when the resume is thin', () => {
    const d = { ...emptyDraft(), education: [{ degree: 'B.Tech', school: 'X', dates: '2022 - 2026', detail: '' }], projects: [{ id: 'a', title: 'Shop', org: '', dates: '', location: '', link: '', tech: [], bullets: ['Built a shop'] }] }
    expect(tips(d)).toHaveLength(3)
  })
})
