import { beforeEach, describe, expect, it, vi } from 'vitest'
import { formUrl, isPageOf, keyFromUrl } from '../../shared/job.ts'
import { checkPack, checkRecord, checkReply, checkRequest, isSite, type JobPack } from '../../shared/messages.ts'
import { answer, trusted, type From } from '../src/messages.ts'
import { SITE } from '../src/site.ts'

const pdf = btoa('%PDF-1.4 made up')
const pack: JobPack = {
  id: 'lever:Acme:11111111-2222-3333-4444-555555555555', title: 'Engineer', company: 'Acme', description: 'Build things',
  applyUrl: 'https://jobs.lever.co/Acme/11111111-2222-3333-4444-555555555555',
  country: '',
  resume: { name: 'Asha - Acme - Resume.pdf', type: 'application/pdf', base64: pdf }, letter: null, madeAt: '2026-12-24T10:00:00.000Z',
}
const record = { id: pack.id, title: 'Engineer', company: 'Acme', applyUrl: pack.applyUrl, description: '', resume: pack.resume, letter: '', answers: [{ question: 'Q', answer: 'A' }], tailored: true, appliedAt: pack.madeAt }
const from: From = { url: `${SITE}#/jobs`, origin: 'https://sahithi-kanjarla.github.io', frameId: 0, tab: { id: 1 } as chrome.tabs.Tab }

describe('which job a page is about', () => {
  it.each([
    ['https://jobs.lever.co/Acme/abc-1/apply?x=1', 'lever:acme:abc-1'], ['https://jobs.ashbyhq.com/acme/abc-1/application', 'ashby:acme:abc-1'],
    ['https://job-boards.greenhouse.io/acme/jobs/42', 'greenhouse:acme:42'], ['https://boards.greenhouse.io/embed/job_app?for=acme&token=42', 'greenhouse:acme:42'],
    ['https://job-boards.eu.greenhouse.io/acme/jobs/42#app', 'greenhouse:acme:42'],
  ])('%s', (url, key) => expect(keyFromUrl(url)).toBe(key))
  it.each([
    'https://jobs.lever.co/acme', 'http://jobs.lever.co/acme/abc', 'https://jobs.lever.co.evil.example/acme/abc', 'https://evil.example/?u=https://jobs.lever.co/acme/abc',
    'https://x@jobs.lever.co/acme/abc', 'https://jobs.lever.co:8443/acme/abc', 'https://boards.greenhouse.io/embed/job_app?for=acme', 'not a link',
  ])('not a job: %s', (url) => expect(keyFromUrl(url)).toBeNull())

  it('one job is never taken for another', () => {
    const lever = { id: 'lever:acme:1', applyUrl: 'https://jobs.lever.co/acme/1' }
    expect(isPageOf('https://jobs.lever.co/acme/1/apply', lever)).toBe(true)
    expect(isPageOf('https://jobs.lever.co/acme/2/apply', lever)).toBe(false)
    expect(isPageOf('https://jobs.lever.co/other/1/apply', lever)).toBe(false)
    const own = { id: 'greenhouse:acme:42', applyUrl: 'https://careers.acme.example/jobs?gh_jid=42' }
    expect(isPageOf('https://careers.acme.example/apply?gh_jid=42', own)).toBe(true)
    expect(isPageOf('https://careers.acme.example/apply?gh_jid=43', own)).toBe(false)
    expect(isPageOf('https://careers.acme.example/apply', own)).toBe(false)
    expect(isPageOf('https://evil.example/apply?gh_jid=42', own)).toBe(false)
    expect(isPageOf('https://careers.acme.example/?gh_jid=1', { id: 'lever:acme:1', applyUrl: 'https://careers.acme.example/x' })).toBe(false)
  })
  it('finds the form', () => {
    expect(formUrl(pack)).toBe(`${pack.applyUrl}/apply`)
    expect(formUrl({ id: 'ashby:a:1', applyUrl: 'https://jobs.ashbyhq.com/a/1?x' })).toBe('https://jobs.ashbyhq.com/a/1/application')
  })
})

describe('message checks', () => {
  it('takes a good job', () => {
    expect(checkPack(structuredClone(pack))).toEqual(pack)
    expect(checkRequest({ v: 1, type: 'job', job: pack })).toMatchObject({ type: 'job' })
  })
  const file = (part: object) => ({ resume: { ...pack.resume, ...part } })
  it.each<[string, object]>([
    ['an extra field', { evil: 1 }], ['no title', { title: ' ' }], ['a number', { title: 5 }], ['a huge title', { title: 'x'.repeat(301) }], ['control characters', { title: 'a\u0000b' }],
    ['another hiring system', { id: 'workday:acme:1' }], ['a strange id', { id: 'lever:../..:1' }],
    ['a link to another job', { applyUrl: 'https://jobs.lever.co/Acme/other' }], ['a link to another site', { applyUrl: 'https://evil.example/' }], ['a script link', { applyUrl: 'javascript:alert(1)' }],
    ['not a PDF', file({ base64: btoa('<html>hello</html>') })], ['another type', file({ type: 'text/html' })], ['a path as name', file({ name: '../../x.pdf' })],
    ['a program', file({ name: 'resume.exe' })], ['bad base64', file({ base64: 'JVBERi0*' })], ['too big', file({ base64: 'JVBERi0' + 'A'.repeat(2_000_001) })],
    ['a bad date', { madeAt: 'yesterday' }], ['a huge description', { description: 'x'.repeat(60_001) }],
  ])('refuses %s', (_name, part) => expect(() => checkPack({ ...pack, ...part })).toThrow())
  it('refuses missing fields and unknown messages', () => {
    const { letter: _letter, ...less } = pack
    expect(() => checkPack(less)).toThrow()
    for (const m of [null, 'hello', [], {}, { type: 'hello' }, { v: 2, type: 'hello' }, { v: 1, type: 'hello', x: 1 }, { v: 1, type: 'details' }, { v: 1, type: 'constructor' }, { v: 1, type: 'answers', id: pack.id, answers: [{ question: 'a' }] }]) {
      expect(() => checkRequest(m), JSON.stringify(m)).toThrow()
    }
  })
  it('checks records and replies too', () => {
    expect(checkRecord(record)).toEqual(record)
    expect(() => checkRecord({ ...record, applyUrl: 'http://x.example' })).toThrow()
    expect(checkReply('records', { ok: true, records: [record] })).toEqual({ ok: true, records: [record] })
    expect(() => checkReply('records', { ok: true, records: [{ ...record, extra: 1 }] })).toThrow()
    expect(() => checkReply('hello', undefined)).toThrow()
    expect(checkReply('hello', { ok: false, error: 'no' })).toEqual({ ok: false, error: 'no' })
  })
})

describe('who is talking', () => {
  it('only the JobScoop page itself', () => {
    expect(trusted(from)).toBe(true)
    const bad: Partial<From>[] = [
      { url: 'https://sahithi-kanjarla.github.io/another-project/' }, { url: 'https://sahithi-kanjarla.github.io/JobScoop-evil/' }, { url: 'https://sahithi-kanjarla.github.io/JobScoop/../x/' },
      { url: 'https://evil.example/JobScoop/' }, { url: 'http://sahithi-kanjarla.github.io/JobScoop/' }, { url: undefined }, { frameId: 3 }, { tab: undefined }, { id: 'another-extension' }, { origin: 'https://evil.example' },
    ]
    for (const b of bad) expect(trusted({ ...from, ...b }), JSON.stringify(b)).toBe(false)
    expect(isSite('nonsense', SITE)).toBe(false)
  })

  const box: Record<string, unknown> = {}
  beforeEach(() => {
    for (const k of Object.keys(box)) delete box[k]
    Object.assign(box, { details: { firstName: 'Asha', email: 'asha@example.com', phone: '+91 90000 00000' }, answers: { q: { question: 'q', answer: 'secret answer' } }, resume: { name: 'common.pdf', type: 'application/pdf', base64: 'COMMON' } })
    vi.stubGlobal('chrome', {
      runtime: { getManifest: () => ({ version: '9' }) },
      storage: { local: {
        get: async (k: null | string | string[]) => Object.fromEntries(Object.entries(box).filter(([key]) => k === null || [k].flat().includes(key))),
        set: async (o: object) => void Object.assign(box, structuredClone(o)),
        remove: async (k: string | string[]) => { for (const x of [k].flat()) delete box[x] },
      } },
    })
  })
  it('stores a job, and gives nothing to a stranger', async () => {
    expect(await answer({ v: 1, type: 'job', job: pack }, { ...from, url: 'https://sahithi-kanjarla.github.io/x/' })).toMatchObject({ ok: false })
    expect(Object.keys(box).some((k) => k.startsWith('pack:'))).toBe(false)
    expect(await answer({ v: 1, type: 'job', job: pack }, from)).toEqual({ ok: true })
    expect(box[`pack:${pack.id.toLowerCase()}`]).toEqual(pack)
  })
  it('never tells the web app the user\'s details, common resume or saved answers', async () => {
    const said = JSON.stringify(await Promise.all([{ type: 'hello' }, { type: 'records' }, { type: 'questions', id: pack.id }, { type: 'gotRecords', keep: [] }].map((m) => answer({ v: 1, ...m }, from))))
    expect(said).toContain('"ready":true')
    for (const s of ['Asha', 'asha@', '90000', 'secret answer', 'COMMON']) expect(said).not.toContain(s)
  })
  it('takes answers only for questions it asked', async () => {
    const send = (question: string) => answer({ v: 1, type: 'answers', id: pack.id, answers: [{ question, answer: 'Because' }] }, from)
    expect(await send('Why us?')).toMatchObject({ ok: false })
    box[`open:${pack.id.toLowerCase()}`] = { id: pack.id, title: '', company: '', questions: ['Why us?'] }
    expect(await send('Your email?')).toMatchObject({ ok: false })
    expect(await send('Why us?')).toEqual({ ok: true })
  })
  it('hands over records and clears only the ones the web app has', async () => {
    const two = { ...record, id: 'lever:acme:2' }
    box[`record:${record.id.toLowerCase()}@${record.appliedAt}`] = record
    box[`record:${two.id}@${two.appliedAt}`] = two
    box[`pack:${record.id.toLowerCase()}`] = pack
    expect(await answer({ v: 1, type: 'records' }, from)).toMatchObject({ ok: true, records: [{ id: record.id }, { id: two.id }] })
    await answer({ v: 1, type: 'gotRecords', keep: [`${record.id.toLowerCase()}@${record.appliedAt}`, 'details'] }, from)
    expect(Object.keys(box).filter((k) => /^(record|pack):/.test(k))).toEqual([`record:${two.id}@${two.appliedAt}`])
    expect(box.details).toBeDefined()
  })
})
