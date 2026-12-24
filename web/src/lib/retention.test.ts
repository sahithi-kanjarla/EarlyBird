import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { keepOnly } from './apply'
import { keepFiles, removalDate, tidyFiles } from './retention'
import { emptyTracker, exportTracker, importTracker, type Stage, type TrackerData } from './tracker'
import { allSaved, dropSaved, getSaved, keepRecord, mergeSaved, noteApplied, putMade, putSaved, type Saved } from './vault'

const D = 86_400_000
const T0 = new Date('2026-01-01T00:00:00Z')
const at = (days: number) => new Date(T0.getTime() + days * D)
const pdf = { name: 'a.pdf', type: 'application/pdf', base64: btoa('%PDF-1.4!') }
const app = (part: Partial<Saved> = {}): Saved => ({ id: 'lever:a:1', title: 'E', company: 'A', applyUrl: 'https://jobs.lever.co/a/1', description: 'JD', resume: pdf, resumeText: 'My words', letter: 'L', answers: [{ question: 'Q', answer: 'A' }], tailored: true, appliedAt: T0.toISOString(), updatedAt: T0.toISOString(), state: 'sent', ...part })
const track = (stage: Stage, day = 0): TrackerData => ({ ...emptyTracker(), items: { 'lever:a:1': { id: 'lever:a:1', title: 'E', company: 'A', apply_url: '', stage, added_at: '', updated_at: at(day).toISOString(), applied_at: T0.toISOString() } } })

beforeEach(async () => {
  for (const a of await allSaved()) await dropSaved(a.id)
})

describe('old resume files', () => {
  it('go 30 days after a rejection or 6 months without a reply, and never otherwise', () => {
    const when = (stage: Stage, day = 0, part = {}) => removalDate(app(part), track(stage, day).items['lever:a:1'])
    expect(when('rejected', 10)).toEqual(at(40))
    expect(when('applied')).toEqual(at(183))
    for (const s of ['screening', 'interview', 'offer', 'saved'] as const) expect(when(s)).toBeNull()
    expect(when('rejected', 0, { keepFile: true })).toBeNull()
    expect(when('applied', 0, { state: 'made' })).toBeNull()
    expect(removalDate(app(), undefined)).toBeNull()
  })
  it('go only a week after the user was told, and every word stays', async () => {
    await putSaved(app())
    const t = track('rejected')
    expect(await tidyFiles(t, at(10))).toEqual({ soon: [], removed: 0 })
    // Not opened for a year: first the notice, then a week.
    const told = await tidyFiles(t, at(365))
    expect(told).toMatchObject({ removed: 0, soon: [{ id: 'lever:a:1', on: at(372) }] })
    expect((await tidyFiles(t, at(371))).removed).toBe(0)
    expect((await getSaved('lever:a:1'))!.resume).not.toBeNull()
    expect((await tidyFiles(t, at(372))).removed).toBe(1)
    expect(await getSaved('lever:a:1')).toMatchObject({ resume: null, resumeText: 'My words', description: 'JD', letter: 'L', answers: [{ question: 'Q', answer: 'A' }], applyUrl: 'https://jobs.lever.co/a/1', fileRemovedAt: at(372).toISOString() })
  })
  it('stay for good when the user wants, and a reply takes the notice back', async () => {
    await putSaved(app())
    await tidyFiles(track('rejected'), at(40))
    await keepFiles(['lever:a:1'], at(41))
    expect(await tidyFiles(track('rejected'), at(400))).toEqual({ soon: [], removed: 0 })
    await putSaved(app())
    await tidyFiles(track('applied'), at(183))
    await tidyFiles(track('interview'), at(184))
    expect((await getSaved('lever:a:1'))!.noticeAt).toBeUndefined()
    expect((await tidyFiles(track('rejected', 184), at(215))).removed).toBe(0)
  })
  it('the export keeps the text and the choice', async () => {
    const [back] = importTracker(exportTracker(emptyTracker(), [app({ keepFile: true, noticeAt: T0.toISOString() })])).applications
    expect(back).toMatchObject({ resumeText: 'My words', keepFile: true })
    expect(back.noticeAt).toBeUndefined()
  })
})

describe('keeping a copy', () => {
  const ready = { job: { id: 'lever:a:1', title: 'E', company: 'A', applyUrl: 'https://jobs.lever.co/a/1' }, description: 'JD', pdf: new TextEncoder().encode('%PDF-1.4'), name: 'Asha', letter: 'Hi [name]', text: 'My words' }
  it('without applying: kept with its draft letter, for any hiring system, and nothing sent', async () => {
    const say = vi.fn()
    vi.stubGlobal('chrome', { runtime: { sendMessage: say } })
    const open = vi.fn()
    vi.stubGlobal('open', open)
    await keepOnly(ready)
    await keepOnly({ ...ready, job: { ...ready.job, id: 'oracle:x:9', applyUrl: 'https://x.example/9' } })
    expect((await allSaved()).map((a) => [a.id, a.state, a.letter, a.resumeText])).toEqual([['lever:a:1', 'made', 'Hi [name]', 'My words'], ['oracle:x:9', 'made', 'Hi [name]', 'My words']])
    expect([say.mock.calls.length, open.mock.calls.length]).toEqual([0, 0])
  })
  it('never replaces what was really sent', async () => {
    await putSaved(app())
    await putMade(app({ state: 'made', resumeText: 'Another draft' }))
    expect(await getSaved('lever:a:1')).toMatchObject({ state: 'sent', resumeText: 'My words' })
  })
  it('keeps the words of the resume when the helper hands over the record', async () => {
    await putMade(app({ state: 'ready' }))
    const { state: _s, updatedAt: _u, resumeText: _t, ...record } = app()
    await keepRecord(record, T0)
    expect(await getSaved('lever:a:1')).toMatchObject({ state: 'sent', resumeText: 'My words' })
  })
  it('a draft made after the hand-over never becomes what was sent', async () => {
    const first = app({ state: 'ready' })
    const draft = app({ state: 'made', resume: { ...pdf, base64: btoa('%PDF-1.4 two') }, resumeText: 'Later words', letter: 'Later' })
    await putMade(first)
    await putMade(draft)
    await putMade(draft)
    expect((await getSaved('lever:a:1'))!.resumeText).toBe('Later words') // the draft is what the user finds
    await noteApplied({ id: 'lever:a:1', title: 'E', company: 'A', apply_url: '' }, T0)
    expect(await getSaved('lever:a:1')).toMatchObject({ state: 'sent', resumeText: 'My words', letter: 'L', resume: pdf })
    await dropSaved('lever:a:1')
    await putMade(first)
    await putMade(draft)
    const { state: _s, updatedAt: _u, resumeText: _t, ...record } = app()
    await keepRecord(record, T0)
    expect((await getSaved('lever:a:1'))!.resumeText).toBe('My words')
    await keepRecord({ ...record, resume: { ...pdf, base64: btoa('%PDF-1.4 my own file') } }, T0)
    expect((await getSaved('lever:a:1'))!.resumeText).toBeUndefined()
  })
  it('an import never replaces what was sent with a draft, nor drops a file or "keep for good"', async () => {
    const later = at(900).toISOString()
    await putSaved(app({ keepFile: true }))
    expect(await mergeSaved([app({ state: 'made', resumeText: 'Draft', updatedAt: later })])).toBe(0)
    await mergeSaved([app({ resume: null, resumeText: undefined, fileRemovedAt: later, updatedAt: later })])
    expect(await getSaved('lever:a:1')).toMatchObject({ state: 'sent', keepFile: true, resume: pdf, resumeText: 'My words' })
    expect((await getSaved('lever:a:1'))!.fileRemovedAt).toBeUndefined()
    await putSaved(app({ state: 'made', updatedAt: later }))
    await mergeSaved([app()])
    expect((await getSaved('lever:a:1'))!.state).toBe('sent')
  })
  it('applied without the helper: the job and its full description are still kept', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ descriptionPlain: 'The whole description' })))
    await noteApplied({ id: 'lever:b:2', title: 'E', company: 'B', apply_url: 'https://jobs.lever.co/b/2' }, T0)
    expect(await getSaved('lever:b:2')).toMatchObject({ state: 'sent', description: 'The whole description', resume: null, applyUrl: 'https://jobs.lever.co/b/2' })
    await noteApplied({ id: 'typed by hand', title: 'E', company: 'B', apply_url: '' }, T0)
    expect(await getSaved('typed by hand')).toBeUndefined()
  })
})
