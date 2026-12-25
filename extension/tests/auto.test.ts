import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ownFormUrl } from '../../shared/job.ts'
import { checkRequest, type JobPack } from '../../shared/messages.ts'
import { whyNotThisForm, whyNotThisJob, type Applied, type JobFacts, type PageFacts } from '../src/auto.ts'
import { answerFor } from '../src/match.ts'
import { exactKey, findForm, scan } from '../src/scan.ts'
import { tidyAuto } from '../src/store.ts'
import type { Row } from '../src/types.ts'

const NOW = new Date('2026-12-24T12:00:00')
const pack: JobPack = {
  id: 'lever:acme:1', title: 'Engineer', company: 'Acme', applyUrl: 'https://jobs.lever.co/acme/1', country: '', description: '', letter: null, madeAt: '2026-12-24T10:00:00.000Z',
  resume: { name: 'mine.pdf', type: 'application/pdf', base64: btoa('%PDF-1.4') },
}
const sent = (part: Partial<Applied> = {}): Applied => ({ id: 'lever:other:9', title: 'Other role', company: 'Other', at: NOW.toISOString(), how: 'auto', state: 'sent', ...part })
const good: JobFacts = { settings: { on: true, perDay: 10, perCompany: 2, minScore: 60 }, group: { jobs: [{ id: 'lever:acme:1', score: 80 }], paused: [] }, id: 'lever:acme:1', pack, applied: [], now: NOW }
const daysAgo = (n: number): string => new Date(NOW.getTime() - n * 86_400_000).toISOString()

describe('stop rules for a job', () => {
  it('goes on when every rule holds', () => expect(whyNotThisJob(good)).toBeNull())
  it.each<[string, Partial<JobFacts>, RegExp]>([
    ['auto apply is off', { settings: { ...good.settings, on: false } }, /off/],
    ['a job the user did not tick', { group: { jobs: [{ id: 'lever:acme:2', score: 99 }], paused: [] } }, /did not tick/],
    ['no resume', { pack: null }, /no resume/],
    ['another job\'s resume', { pack: { ...pack, id: 'lever:acme:2' } }, /no resume/],
    ['applied before', { applied: [sent({ id: 'lever:ACME:1' })] }, /already applied/],
    ['applied before by hand', { applied: [sent({ id: 'lever:acme:1', how: 'you', at: daysAgo(400) })] }, /already applied/],
    ['an unclear result', { applied: [sent({ id: 'lever:acme:1', state: 'unclear' })] }, /may already/],
    ['a run that broke while sending', { applied: [sent({ id: 'lever:acme:1', state: 'sending' })] }, /may already/],
    ['a rejected form', { applied: [sent({ id: 'lever:acme:1', state: 'rejected' })] }, /did not accept/],
    ['the same role under another number', { applied: [sent({ id: 'lever:acme:7', title: 'engineer', company: 'ACME' })] }, /this role/],
    ['interview stage', { group: { ...good.group, paused: ['acme'] } }, /interview/],
    ['a weak match', { group: { jobs: [{ id: 'lever:acme:1', score: 59 }], paused: [] } }, /59 of 100/],
    ['the daily limit', { applied: Array.from({ length: 10 }, (_, i) => sent({ id: `lever:o${i}:1`, company: `O${i}` })) }, /limit of 10/],
    ['the company limit', { applied: [sent({ id: 'lever:acme:3', company: 'Acme' }), sent({ id: 'lever:acme:4', company: 'Acme', title: 'B', at: daysAgo(20) })] }, /already sent 2 to Acme/],
  ])('stops for %s', (_n, part, why) => expect(whyNotThisJob({ ...good, ...part })).toMatch(why))

  it('counts only today for the day, 30 days for a company, and all states', () => {
    const nine = Array.from({ length: 9 }, (_, i) => sent({ id: `lever:o${i}:1`, company: `O${i}`, state: i % 2 ? 'unclear' : 'rejected' }))
    expect(whyNotThisJob({ ...good, applied: [...nine, sent({ id: 'lever:x:1', at: daysAgo(1) }), sent({ id: 'lever:y:1', how: 'you' })] })).toBeNull()
    expect(whyNotThisJob({ ...good, applied: [...nine, sent({ id: 'lever:x:1', state: 'sending' })] })).toMatch(/limit/)
    expect(whyNotThisJob({ ...good, applied: [sent({ company: 'Acme', at: daysAgo(31) }), sent({ id: 'lever:acme:4', company: 'Acme', at: daysAgo(1) })] })).toBeNull()
  })
  it('a stored setting can never go past the limits', () => {
    expect(tidyAuto({ on: 'yes' as never, perDay: 500, perCompany: 0, minScore: Number.NaN })).toEqual({ on: false, perDay: 10, perCompany: 2, minScore: 60 })
    expect(tidyAuto(undefined).on).toBe(false)
  })
})

const row = (label: string, status: Row['status'], value = 'x', required = true, kind: Row['kind'] = 'text'): Row => ({ id: label, label, kind, required, status, note: '', value, canSave: true, open: false, reusable: false })
const fine: PageFacts = { rightJob: true, captcha: false, secret: false, valid: true, buttons: 1 }
const rows = [row('Resume', 'filled', 'mine.pdf', true, 'file'), row('Email', 'filled')]

describe('stop rules for a form', () => {
  it('goes on when every rule holds', () => {
    expect(whyNotThisForm(rows, fine, pack)).toEqual([])
    expect(whyNotThisForm([...rows, row('Website', 'optional', '', false), row('Gender', 'yours', '', false)], fine, pack)).toEqual([])
  })
  it.each<[string, Row[], Partial<PageFacts>, RegExp]>([
    ['another job\'s page', [], { rightJob: false }, /not about this job/],
    ['a captcha', [], { captcha: true }, /person/],
    ['a password or code', [], { secret: true }, /password/],
    ['a question without an answer', [row('Why us?', 'needs', '')], {}, /Needs your answer: “Why us\?”/],
    ['a required answer that was not kept', [row('Phone', 'filled', '')], {}, /Needs your answer/],
    ['an answer to check', [row('Notice period', 'check')], {}, /Please check/],
    ['an optional answer to check', [row('Relocate?', 'check', 'Yes', false)], {}, /Please check/],
    ['a personal question', [row('Disability', 'yours', '')], {}, /Only you/],
    ['a consent box', [row('I agree to the terms', 'yours', '', true, 'tick')], {}, /Only you/],
    ['a personal answer somebody else filled', [row('Gender', 'yours', 'Woman', false)], {}, /already has an answer/],
    ['text that was there before', [row('Phone', 'kept')], {}, /before the helper/],
    ['a form that is not complete', [], { valid: false }, /missing/],
    ['no Submit button', [], { buttons: 0 }, /more pages/],
    ['two Submit buttons', [], { buttons: 2 }, /more than one/],
  ])('stops for %s', (_n, more, page, why) => expect(whyNotThisForm([...rows, ...more], { ...fine, ...page }, pack).join()).toMatch(why))
  it('stops when this job\'s resume is not on the form', () => {
    for (const r of [row('Resume', 'filled', 'common.pdf', true, 'file'), row('Resume', 'kept', 'mine.pdf', true, 'file'), row('Resume', 'needs', '', true, 'file')]) {
      expect(whyNotThisForm([r, row('Email', 'filled')], fine, pack).join()).toMatch(/resume for this job/)
    }
  })
})

it('Keka and Zoho Recruit are never submitted, whatever the page shows', () => {
  for (const id of ['keka:a:1', 'zoho_recruit:a.zohorecruit.in:1']) expect(whyNotThisForm(rows, fine, { ...pack, id }).join()).toMatch(/only you/)
})

describe('the page', () => {
  const job = { id: pack.id, applyUrl: pack.applyUrl }
  const URL_ = `${pack.applyUrl}/apply`
  // A new copy each time, as on a newly opened page.
  const fresh = async () => { vi.resetModules(); return import('../src/submit.ts') }
  const form = (extra = '', button = '<button type="submit">Submit application</button>') => {
    document.body.innerHTML = `<form><input type="file" id="cv" aria-label="Resume"><label for="e">Email</label><input id="e" type="email" required value="a@example.com">${extra}${button}</form>`
    Object.defineProperty(document.getElementById('cv')!, 'files', { configurable: true, value: [{ name: 'mine.pdf' }] })
  }
  const answers = () => Object.fromEntries(scan(findForm(document)!).map((q) => [q.id, q.kind === 'file' ? 'mine.pdf' : (q.controls[0] as HTMLInputElement).value]))
  let submits = 0
  beforeEach(() => {
    submits = 0
    document.onsubmit = (e) => { e.preventDefault(); submits++ }
    HTMLElement.prototype.getBoundingClientRect = () => ({ width: 300, height: 74, right: 300, bottom: 74, left: 0, top: 0, x: 0, y: 0, toJSON: () => '' })
  })

  it('a Cancel on the page holds: no new countdown, and no press', async () => {
    form()
    const attach = vi.spyOn(Element.prototype, 'attachShadow')
    const { countdown, press } = await fresh()
    expect(countdown(10)).toBe(false)
    const root = attach.mock.results[0].value as ShadowRoot
    root.querySelector('button')!.click()
    expect(countdown(9)).toBe(true)
    expect(countdown(null)).toBe(true)
    expect(press({ job, resume: 'mine.pdf', answers: answers() }, document, URL_)).toMatchObject({ pressed: false })
    expect(submits).toBe(0)
    attach.mockRestore()
  })
  it('presses once, and never again', async () => {
    form()
    const { press } = await fresh()
    expect(press({ job, resume: 'mine.pdf', answers: answers() }, document, URL_)).toMatchObject({ pressed: true })
    expect(press({ job, resume: 'mine.pdf', answers: answers() }, document, URL_)).toMatchObject({ pressed: false })
    expect(submits).toBe(1)
  })
  it.each<[string, () => void, string]>([
    ['the address is another job\'s', () => form(), 'https://jobs.lever.co/acme/2/apply'],
    ['a captcha came', () => form('<div class="h-captcha"></div>'), URL_],
    ['it wants a code', () => form('<label for="o">Security code</label><input id="o">'), URL_],
    ['a required box is empty', () => form('<input id="z" required aria-label="New">'), URL_],
    ['there are two submit buttons', () => form('', '<button type="submit">Submit application</button><button type="submit">Submit</button>'), URL_],
    ['the button only goes to the next page', () => form('', '<button type="submit">Next</button>'), URL_],
    ['the button is off', () => form('', '<button type="submit" disabled>Submit application</button>'), URL_],
  ])('does not press when %s', async (_n, draw, url) => {
    draw()
    const { press } = await fresh()
    expect(press({ job, resume: 'mine.pdf', answers: answers() }, document, url)).toMatchObject({ pressed: false })
    expect(submits).toBe(0)
  })
  it('does not press when an answer or a question changed after the check', async () => {
    form()
    const { press } = await fresh()
    const before = answers()
    ;(document.getElementById('e') as HTMLInputElement).value = 'other@example.com'
    expect(press({ job, resume: 'mine.pdf', answers: before }, document, URL_)).toMatchObject({ pressed: false, why: /changed/ })
    form('<label for="n">New question</label><input id="n">')
    expect(press({ job, resume: 'mine.pdf', answers: before }, document, URL_)).toMatchObject({ pressed: false })
    expect(submits).toBe(0)
  })
  it('does not press when the site let go of the resume', async () => {
    form()
    const { press } = await fresh()
    const before = answers()
    Object.defineProperty(document.getElementById('cv')!, 'files', { configurable: true, value: [] })
    expect(press({ job, resume: 'mine.pdf', answers: before }, document, URL_)).toMatchObject({ pressed: false })
    expect(press({ job, resume: 'mine.pdf', answers: { ...before, 'resume|file|0': '' } }, document, URL_)).toMatchObject({ pressed: false, why: /resume/ })
    expect(submits).toBe(0)
  })
  it.each([['lever', 1], ['ashby', 1], ['greenhouse', 1]])('finds the one Submit button of a real %s form', async (name, n) => {
    document.documentElement.innerHTML = readFileSync(`tests/fixtures/${name}.html`, 'utf8')
    const { submitButtons } = await fresh()
    // jsdom has no layout; hide what the site's own style sheet hides.
    document.querySelectorAll<HTMLElement>('button.hidden').forEach((b) => { b.hidden = true })
    expect(submitButtons(findForm(document)!)).toHaveLength(n)
  })
  it('a captcha that asks nothing does not stop it', async () => {
    form('<div class="h-captcha" data-size="invisible"></div><div class="grecaptcha-badge"><iframe title="reCAPTCHA"></iframe></div>')
    expect((await fresh()).captchaAsks(document)).toBe(false)
  })

  it('calls it sent only when the form is gone and the page says so', async () => {
    const { outcome } = await fresh()
    const none = { said: false, errors: [] }
    const see = (html: string, before = none) => { document.body.innerHTML = html; return outcome(before, document).state }
    expect(see('<h1>Thank you for applying!</h1>')).toBe('sent')
    expect(see('<p>Your application has been submitted</p>')).toBe('sent')
    expect(see('<h1>Thank you for your interest</h1>')).toBe('waiting')
    expect(see('<h1>Loading</h1>')).toBe('waiting')
    expect(see('<h1>Thank you for applying!</h1>', { said: true, errors: [] })).toBe('waiting')
    form('<p>Thank you for applying to Acme</p>')
    expect(outcome(none, document).state).toBe('waiting')
    form('<p role="alert">Email is not valid</p>')
    expect(outcome(none, document)).toEqual({ state: 'rejected', note: 'Email is not valid' })
    expect(outcome({ said: false, errors: ['Email is not valid'] }, document).state).toBe('waiting')
    expect(see('<div class="h-captcha">x</div>')).toBe('captcha')
    expect(see('<p>We have received your application. Enter the code we sent.</p><label for="o">Security code</label><input id="o">')).toBe('captcha')
  })
})

describe('the group message', () => {
  const group = (jobs: unknown, paused: unknown = []) => () => checkRequest({ v: 1, type: 'group', group: { jobs, paused } })
  const j = (id: string, score: unknown = 80) => ({ id, score })
  it('takes at most 10 different jobs with a score', () => {
    expect(group([j('lever:a:1')], ['Acme'])).not.toThrow()
    expect(group([])).toThrow()
    expect(group(Array.from({ length: 11 }, (_, i) => j(`lever:a:${i}`)))).toThrow()
    expect(group([j('lever:a:1'), j('lever:A:1')])).toThrow()
    for (const s of [101, -1, Number.NaN, '80', null]) expect(group([j('lever:a:1', s)])).toThrow()
    expect(group([j('workday:a:1')])).toThrow()
    expect(() => checkRequest({ v: 1, type: 'group', group: { jobs: [j('lever:a:1')], paused: [], start: true } })).toThrow()
  })
  it('opens a company\'s Greenhouse form on Greenhouse', () => {
    expect(ownFormUrl({ id: 'greenhouse:acme:42', applyUrl: 'https://acme.example/jobs?gh_jid=42' })).toBe('https://boards.greenhouse.io/embed/job_app?for=acme&token=42')
    expect(ownFormUrl(pack)).toBe(`${pack.applyUrl}/apply`)
  })
})

it('"always right" makes a saved answer sure, but not for a personal question', () => {
  const q = (label: string) => ({ id: '', label, kind: 'text' as const, required: true, options: [], controls: [], box: document.body })
  const ask = (label: string, always?: boolean) => answerFor(q(label), { details: {} as never, answers: { [exactKey(label)]: { question: label, answer: '30 days', company: 'Old', always } } }, { resume: true })
  expect(ask('Can you join us in 30 days?', true)).toMatchObject({ sure: true })
  expect(ask('Can you join us in 30 days?')).toMatchObject({ sure: false })
  expect(ask('Do you have a disability?', true)).toMatchObject({ do: 'yours' })
})
