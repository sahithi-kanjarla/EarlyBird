import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { JobPack } from '../../shared/messages.ts'
import { checkRecord } from '../../shared/messages.ts'
import { fillAccount, findAccount } from '../src/account.ts'
import { fromCopy } from '../src/copy.ts'
import { fillForm } from '../src/fill.ts'
import { packFor, storeFor } from '../src/forJob.ts'
import { sameForm, sentFrom, toRecord } from '../src/record.ts'
import { findForm, scan } from '../src/scan.ts'
import { EMPTY, type Details, type Row, type Store } from '../src/types.ts'

const ASHA: Details = { ...EMPTY, firstName: 'Asha', lastName: 'Example', email: 'asha@example.com', phone: '+91 90000 00000', country: 'India' }
const file = (name: string) => ({ name, type: 'application/pdf', base64: btoa(`%PDF-1.4 ${name}`) })
const pack = (id: string, applyUrl: string): JobPack => ({ id, title: 'Engineer', company: 'Acme', applyUrl, country: '', description: 'JD', resume: file(`${id.split(':').pop()}.pdf`), letter: null, madeAt: '2026-12-24T10:00:00.000Z' })
const one = pack('lever:acme:1', 'https://jobs.lever.co/acme/1')
const own = pack('greenhouse:acme:42', 'https://careers.acme.example/job?gh_jid=42')

describe('which resume a form gets', () => {
  beforeEach(() => {
    const box: Record<string, unknown> = { details: ASHA, resume: file('common.pdf'), answers: {}, 'pack:lever:acme:1': one, 'pack:greenhouse:acme:42': own, 'approved:lever:acme:1': [{ question: 'Why us?', answer: 'Mine' }] }
    vi.stubGlobal('chrome', { storage: { local: { get: async (k: null | string | string[]) => Object.fromEntries(Object.entries(box).filter(([key]) => k === null || [k].flat().includes(key))) } } })
  })
  it.each([
    ['https://jobs.lever.co/acme/1/apply', '1.pdf'], ['https://jobs.lever.co/Acme/1', '1.pdf'],
    ['https://jobs.lever.co/acme/2/apply', 'common.pdf'], ['https://jobs.lever.co/other/1/apply', 'common.pdf'], ['https://jobs.ashbyhq.com/acme/1', 'common.pdf'],
    ['https://careers.acme.example/apply?gh_jid=42', '42.pdf'], ['https://job-boards.greenhouse.io/embed/job_app?for=acme&token=42', '42.pdf'],
    ['https://careers.acme.example/apply?gh_jid=43', 'common.pdf'], ['https://careers.acme.example/apply', 'common.pdf'], ['https://evil.example/?gh_jid=42', 'common.pdf'],
  ])('%s: %s', async (url, name) => {
    expect((await storeFor(url)).store.resume?.name).toBe(name)
    expect((await packFor(url))?.resume.name ?? 'common.pdf').toBe(name)
  })
  it('approved answers stay with their job', async () => {
    expect((await storeFor(one.applyUrl)).store.approved).toEqual({ 'why us': 'Mine' })
    expect((await storeFor('https://jobs.lever.co/acme/2')).store.approved).toEqual({})
  })
})

// jsdom has no DataTransfer, and does not let a script set the files of a box.
class Transfer { files: File[] = []; items = { add: (f: File) => void this.files.push(f) } }

describe('filling with one job\'s files', () => {
  const store: Store = { details: ASHA, answers: {}, resume: one.resume, job: one, letter: { text: 'Dear team', file: file('letter.pdf') } }
  beforeEach(() => {
    vi.stubGlobal('DataTransfer', Transfer)
    Object.defineProperty(HTMLInputElement.prototype, 'files', { configurable: true, get() { return (this as { f?: File[] }).f ?? [] }, set(v) { (this as { f?: File[] }).f = v } })
    document.body.innerHTML = `<form><label for="cv">Resume</label><input type="file" id="cv" required><label for="cl">Cover letter</label><input type="file" id="cl">
      <label for="email">Email</label><input id="email" type="email" required></form>`
  })
  const attached = (id: string) => (document.getElementById(id) as HTMLInputElement).files?.[0]?.name

  it('attaches the resume and the chosen letter', async () => {
    const rows = (await fillForm(document, store, () => true))!
    expect([attached('cv'), attached('cl')]).toEqual(['1.pdf', 'letter.pdf'])
    expect(rows.find((r) => r.label === 'Resume')?.status).toBe('filled')
  })
  it('attaches nothing when the page is about another job', async () => {
    expect(await fillForm(document, store, () => false)).toBeNull()
    expect(attached('cv')).toBeUndefined()
  })
  it('stops when the page changes to another job while filling', async () => {
    let asked = 0
    expect(await fillForm(document, store, () => ++asked < 2)).toBeNull()
    expect(attached('cv')).toBeUndefined()
    expect((document.getElementById('email') as HTMLInputElement).value).toBe('')
  })
})

describe('what is kept', () => {
  const row = (label: string, value: string, extra: Partial<Row> = {}): Row => ({ id: label, label, kind: 'text', required: true, status: 'filled', note: '', value, canSave: true, open: false, reusable: false, ...extra })
  const where = { url: 'https://jobs.lever.co/acme/1/apply', title: 'Acme' }
  const now = new Date('2026-12-24T11:00:00Z')
  it('keeps the exact files and answers, but no personal answer', () => {
    const rows = [row('Resume', '1.pdf', { kind: 'file' }), row('Email', 'asha@example.com'), row('Gender', 'Woman', { status: 'yours' })]
    const r = checkRecord(toRecord(sentFrom(where, one, file('common.pdf'), rows)!, now, file('common.pdf')))
    expect(r).toMatchObject({ id: one.id, tailored: true, resume: one.resume, description: 'JD', letter: '' })
    expect(r.answers).toHaveLength(2)
    expect(JSON.stringify(r)).not.toContain('Woman')
  })
  it('without a tailored resume keeps the common one; with another file attached keeps none', () => {
    const common = file('my:cv.pdf')
    const sent = sentFrom(where, null, common, [row('Resume', 'my:cv.pdf', { kind: 'file' })])!
    expect(checkRecord(toRecord(sent, now, common))).toMatchObject({ id: 'lever:acme:1', company: 'acme', tailored: false, resume: { name: 'my cv.pdf' } })
    const other = sentFrom(where, one, common, [row('Resume', 'mine-instead.pdf', { kind: 'file' })])!
    expect(toRecord(other, now, common)).toMatchObject({ tailored: false, resume: null })
  })
})

it('a common resume changed since then is not passed off as the one sent', () => {
  const at = { url: 'https://jobs.lever.co/acme/1/apply', title: 'A' }
  const row: Row = { id: 'r', label: 'Resume', kind: 'file', required: true, status: 'filled', note: '', value: 'cv.pdf', canSave: false, open: false, reusable: false }
  const sent = sentFrom(at, null, file('cv.pdf'), [row])!
  expect(toRecord(sent, new Date(), file('cv.pdf')).resume).not.toBeNull()
  expect(toRecord(sent, new Date(), { ...file('cv.pdf'), base64: btoa('%PDF-1.4 another and longer one') }).resume).toBeNull()
})

it('knows when a tab went to another form', () => {
  const at = { url: 'https://jobs.ashbyhq.com/acme/1/application', key: 'ashby:acme:1' }
  expect(sameForm('https://jobs.ashbyhq.com/acme/1/application#x', at, null)).toBe(true)
  expect(sameForm('https://jobs.ashbyhq.com/acme/2/application', at, null)).toBe(false)
  expect(sameForm('https://jobs.lever.co/acme/1/apply', { url: '', key: null }, one)).toBe(true)
  expect(sameForm('https://jobs.lever.co/acme/2/apply', { url: '', key: null }, one)).toBe(false)
  expect(sameForm('https://a.example/apply?x=2', { url: 'https://a.example/apply?x=1', key: null }, null)).toBe(false)
})

describe('login pages', () => {
  const html = `<h1>Create an account</h1><form><label for="n">Full name</label><input id="n"><label for="e">Email</label><input id="e" type="email">
    <label for="u">Username</label><input id="u"><label for="c">Verification code</label><input id="c"><label for="o">Enter code</label><input id="o" autocomplete="one-time-code">
    <label for="p">Password</label><input id="p" type="password"><label><input type="checkbox" id="t"> I accept the terms</label><button>Create account</button></form>`
  it('fills name and email only, and presses nothing', async () => {
    document.body.innerHTML = html
    let sent = 0
    const pressed = vi.fn()
    document.addEventListener('submit', () => sent++)
    document.querySelector('button')!.addEventListener('click', pressed)
    const read = vi.fn()
    Object.defineProperty(document.getElementById('p')!, 'value', { get: read, set: read })
    expect(await fillAccount(document, { details: ASHA, resume: null, answers: {} })).toEqual(['Full name', 'Email'])
    expect(['n', 'e', 'u', 'c', 'o'].map((i) => (document.getElementById(i) as HTMLInputElement).value)).toEqual(['Asha Example', 'asha@example.com', '', '', ''])
    expect((document.getElementById('t') as HTMLInputElement).checked).toBe(false)
    expect([sent, pressed.mock.calls.length, read.mock.calls.length]).toEqual([0, 0, 0])
  })
  it('is not confused by an application or a newsletter', () => {
    document.body.innerHTML = '<form><input type="email" name="email"><button>Subscribe</button></form>'
    expect(findAccount(document)).toBeNull()
    document.body.innerHTML = '<form><input type="file"><input type="email"><input type="password"></form>'
    expect(findAccount(document)).toBeNull()
  })
  it('never even lists passwords, codes or captchas of an application form', () => {
    document.body.innerHTML = `<form><input type="file" id="cv"><label for="e">Email</label><input id="e" type="email">
      <label for="a">Password</label><input id="a" type="text"><label for="b">Security code</label><input id="b"><label for="d">OTP</label><input id="d">
      <div class="h-captcha"><textarea name="h-captcha-response"></textarea></div><label for="q">How would you explain a password manager to a child?</label><textarea id="q"></textarea></form>`
    expect(scan(findForm(document)!).map((q) => q.controls[0].id)).toEqual(['cv', 'e', 'q'])
  })
})

it('reads back a copy made before an update, and only known boxes', () => {
  const got = fromCopy(JSON.stringify({ details: { firstName: 'Asha', evil: 'x', email: 5 }, answers: { a: { question: 'Notice?', answer: '30 days', more: 1 }, b: 7 } }))
  expect(got).toEqual({ details: { firstName: 'Asha' }, answers: { notice: { question: 'Notice?', answer: '30 days' } } })
  expect(() => fromCopy('{}')).toThrow()
})

it('asks for no more than it needs', () => {
  const m = JSON.parse(readFileSync('static/manifest.json', 'utf8'))
  expect(m.permissions).toEqual(['activeTab', 'scripting', 'sidePanel', 'storage'])
  expect(m.externally_connectable).toEqual({ matches: ['https://sahithi-kanjarla.github.io/JobScoop/*'] })
  expect(m.content_scripts ?? m.web_accessible_resources).toBeUndefined()
  // Asked for one company at a time, never all at once (run.ts).
  expect(m.optional_host_permissions).toEqual(['https://*.keka.com/*', 'https://*.zohorecruit.com/*', 'https://*.zohorecruit.in/*', 'https://*.zohorecruit.eu/*'])
  expect(m.host_permissions.every((h: string) => /^https:\/\/(job-)?(boards|jobs)(\.eu)?\.(greenhouse\.io|lever\.co|ashbyhq\.com)\/\*$/.test(h))).toBe(true)
  expect(m.content_security_policy.extension_pages).toContain("connect-src 'none'")
})
