// Each of these was found by the security review of 2026-12-24.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { keyFromUrl } from '../../shared/job.ts'
import { fillForm } from '../src/fill.ts'
import { answerFor, maySave, pickOption } from '../src/match.ts'
import { asksSecret, exactKey, findForm, scan } from '../src/scan.ts'
import { EMPTY, type Question, type SavedAnswers } from '../src/types.ts'

const q = (label: string, extra: Partial<Question> = {}): Question => ({ id: label, label, kind: 'text', required: true, options: [], controls: [], box: document.body, ...extra })
const saved = (question: string, answer: string, company = 'Old'): SavedAnswers => ({ [exactKey(question)]: { question, answer, company } })
const ask = (question: Question, answers: SavedAnswers = {}, extra = {}) => answerFor(question, { details: { ...EMPTY, email: 'a@example.com', skills: 'C, Python', workCountries: 'India' }, answers, ...extra }, { resume: true })
const yn = { kind: 'radio' as const, options: ['Yes', 'No'] }

describe('signs that change the meaning', () => {
  it('C, C++ and C# are three things', () => {
    const mine = saved('Years of experience in C++?', '5')
    expect(ask(q('Years of experience in C++?'), mine)).toMatchObject({ value: '5' })
    for (const other of ['C#', 'C', 'C--']) expect(ask(q(`Years of experience in ${other}?`), mine).do).toBe('leave')
    expect(ask(q('Have you used C?', yn))).toMatchObject({ value: 'Yes' })
    expect(ask(q('Have you used C++?', yn)).do).toBe('leave')
  })
  it('picks the right option, or none', () => {
    expect(pickOption(['C', 'C#', 'C++'], 'C++')).toBe(2)
    expect(pickOption(['< 3 years', '> 3 years'], '> 3 years')).toBe(1)
    expect(pickOption(['5%', '5'], '5')).toBe(1)
    expect(pickOption(['Yes', 'yes'], 'Yes')).toBe(-1)
    expect(pickOption(['Yes - now', 'No'], 'Yes')).toBe(0)
  })
  it('finds answers saved by the first version, and small changes in punctuation', () => {
    expect(ask(q('Notice period in days *:'), { 'notice period in days': { question: 'Notice period in days?', answer: '30' } })).toMatchObject({ value: '30', sure: false })
  })
})

it('a saved work-permission answer is never sure without a country in the question', () => {
  for (const l of ['Are you legally authorized to work in the country in which you are applying?', 'Do you need visa sponsorship?']) {
    expect(ask(q(l), saved(l, 'Yes'))).toMatchObject({ value: 'Yes', sure: false })
  }
  const named = 'Are you authorized to work in India?'
  expect(ask(q(named), saved(named, 'Yes'))).toMatchObject({ sure: true })
})

describe('codes and passwords', () => {
  it.each([
    '<fieldset><legend>Security code</legend><input id="c1"></fieldset>', '<div class="field"><label>Enter the 6-digit code</label><div><input id="c1"></div></div>',
    '<div class="field"><label>Your sign-in</label><input maxlength="1"><input maxlength="1"><input maxlength="1"><input maxlength="1"></div>',
  ])('are not read when only a title asks for them: %s', (html) => {
    document.body.innerHTML = `<form><input type="file"><label for="e">Email</label><input id="e" type="email">${html}</form>`
    expect(scan(findForm(document)!).map((x) => x.kind)).toEqual(['file', 'text'])
    expect(asksSecret(document)).toBe(true)
  })
  it('an ordinary form asks for none', () => {
    document.body.innerHTML = '<form><input type="file"><label for="e">Email</label><input id="e"><label for="p">PIN code</label><input id="p"></form>'
    expect(asksSecret(document)).toBe(false)
  })
})

it('knows a personal question by short names and by its choices', () => {
  const all = [q('DOB'), q('Age'), q('PAN'), q('Category'), q('Category (SC/ST/OBC/General)'), q('Please select', { kind: 'select', options: ['Male', 'Female', 'Other'] }), q('Please select', { kind: 'radio', options: ['Yes', 'Prefer not to say'] })]
  for (const x of all) expect([x.label, ask(x).do, maySave(x)]).toEqual([x.label, 'yours', false])
  for (const l of ['Can you travel pan India?', 'Which stage are you at?']) expect(ask(q(l)).do).toBe('leave')
})

it('an address that names two jobs names none', () => {
  expect(keyFromUrl('https://boards.greenhouse.io/embed/job_app?for=a&token=1&token=2')).toBeNull()
  expect(keyFromUrl('https://boards.greenhouse.io/embed/job_app?for=a&for=b&token=1')).toBeNull()
})

describe('while filling', () => {
  beforeEach(() => {
    vi.stubGlobal('DataTransfer', class { files: File[] = []; items = { add: (f: File) => void this.files.push(f) } })
    Object.defineProperty(HTMLInputElement.prototype, 'files', { configurable: true, get() { return (this as { f?: File[] }).f ?? [] }, set(v) { (this as { f?: File[] }).f = v } })
  })
  it('the same question twice is never sure', async () => {
    document.body.innerHTML = '<form><input type="file"><label for="email">Email</label><input id="email"><label for="a">If yes, explain</label><input id="a"><label for="b">If yes, explain</label><input id="b"></form>'
    const rows = await fillForm(document, { details: { ...EMPTY, email: 'a@example.com' }, resume: null, answers: {}, approved: { [exactKey('If yes, explain')]: 'Mine' } })
    expect(rows!.filter((r) => r.label === 'If yes, explain').map((r) => r.status)).toEqual(['check', 'check'])
  })
  it('sees that the site let go of the resume', async () => {
    document.body.innerHTML = '<form><div class="field"><label for="cv">Resume</label><input type="file" id="cv"></div><label for="email">Email</label><input id="email"></form>'
    const cv = document.getElementById('cv') as HTMLInputElement
    cv.addEventListener('change', () => setTimeout(() => { cv.files = [] as never }, 200))
    const rows = await fillForm(document, { details: { ...EMPTY, email: 'a@example.com' }, answers: {}, resume: { name: 'r.pdf', type: 'application/pdf', base64: btoa('x') } })
    expect(rows!.find((r) => r.label === 'Resume')).toMatchObject({ status: 'needs', value: '' })
  })
})
