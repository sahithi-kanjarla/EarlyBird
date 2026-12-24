import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fromProfile } from '../src/details.ts'
import { fillForm, forNumberBox, safeClick } from '../src/fill.ts'
import { answerFor, maySave, pickOption } from '../src/match.ts'
import { findForm, questionKey, scan } from '../src/scan.ts'
import { EMPTY, type Details, type Question, type Row, type Store } from '../src/types.ts'

// A made-up person.
const ASHA: Details = {
  ...EMPTY, firstName: 'Asha', lastName: 'Example', email: 'asha@example.com', phone: '+91 90000 00000',
  city: 'Hyderabad', country: 'India', linkedin: 'https://www.linkedin.com/in/asha-example',
  github: 'https://github.com/asha-example', gradYear: '2026', yearsExperience: '0', noticePeriod: 'Immediate', expectedPay: '10 LPA', workCountries: 'India', relocate: 'Yes',
}
const page = (name: string): void => {
  document.documentElement.innerHTML = readFileSync(`tests/fixtures/${name}.html`, 'utf8')
}
const questions = (name: string): Question[] => {
  page(name)
  return scan(findForm(document)!)
}
const ask = (label: string, extra: Partial<Question> = {}): Question => ({
  id: label, label, kind: 'text', required: true, options: [], controls: [], box: document.body, ...extra,
})
const answer = (label: string, d = ASHA, saved = {}, extra: Partial<Question> = {}) => answerFor(ask(label, extra), { details: d, answers: saved, company: 'Now Co' }, { resume: true })
const store: Store = { details: ASHA, resume: null, answers: {} }
const rowOf = (rows: Row[], label: string): Row => rows.find((r) => r.label === label)!

describe('finding questions on saved real forms', () => {
  it.each([
    ['greenhouse', 'Resume/CV', 'Country'],
    ['greenhouse-company-page', 'Resume/CV', 'Phone'],
    ['lever', 'Resume/CV', 'Current location'],
    ['ashby', 'Resume', 'Location'],
    ['ashby-checks', 'Upload your current CV', 'Full Name'],
  ])('%s', (name, file, other) => {
    const all = questions(name)
    expect(all.find((q) => q.kind === 'file' && q.label === file)?.required).toBe(true)
    expect(all.find((q) => q.label === other)?.required).toBe(true)
    expect(all.every((q) => q.label && !/[*✱]/.test(q.label))).toBe(true)
    expect(new Set(all.map((q) => q.id)).size).toBe(all.length)
  })

  it('ignores other forms on the page', () => {
    document.body.innerHTML = '<form><input type="email" name="email"><button>Subscribe</button></form>'
    expect(findForm(document)).toBeNull()
  })

  it('skips boxes hidden to catch bots', () => {
    document.body.innerHTML = `<form><input type="file" id="cv"><label for="email">Email</label><input id="email" type="email">
      <div aria-hidden="true"><label for="x">Website</label><input id="x"></div><input name="trap" tabindex="-1"></form>`
    expect(scan(findForm(document)!).map((q) => q.kind)).toEqual(['file', 'text'])
  })
})

describe('choosing answers', () => {
  it.each([
    ['First Name', 'Asha'], ['Full name', 'Asha Example'], ['Email Address', 'asha@example.com'],
    ['LinkedIn Profile', ASHA.linkedin], ['LinkdIn Profile', ASHA.linkedin], ['Location (City)', 'Hyderabad'],
    ['What is the year of passing out?', '2026'],
  ])('%s', (label, value) => {
    expect(answer(label)).toMatchObject({ do: 'fill', value, sure: true })
  })

  it.each([
    ['Share the link for your LinkedIn profile -', ASHA.linkedin], ['How many years of professional experience do you have?', '0'],
    ['How soon would you be able to join if we were to extend an offer?', 'Immediate'],
  ])('%s: please check', (label, value) => {
    expect(answer(label)).toMatchObject({ do: 'fill', value, sure: false })
  })

  it.each(['Desired Annual Salary', 'Are you willing to relocate to Pune?'])('%s is please check', (label) => {
    expect(answer(label)).toMatchObject({ do: 'fill', sure: false })
  })

  it.each([
    'Why do you want to work here?', 'Name of your manager', 'How many years of Python experience do you have?',
    'What is the name of your favourite product?', 'Phone number of a reference', 'Is LinkedIn where you found us?',
    'Please share what you like about our LinkedIn page',
  ])('does not guess: %s', (label) => {
    expect(answer(label).do).toBe('leave')
  })

  it.each([
    'Gender', 'Are you Hispanic/Latino?', 'Veteran Status', 'What is your age range?', 'Do you have a disability?', 'Caste category',
    'I agree to the privacy policy', 'By submitting, I certify this is true', 'Please review the NDA',
    'Please confirm you have read and understood our privacy policy.',
  ])('never answers, saves or reuses: %s', (label) => {
    const saved = { [questionKey(label)]: { question: label, answer: 'Yes' } }
    expect(answer(label, ASHA, saved).do).toBe('yours')
    expect(maySave(ask(label))).toBe(false)
  })

  it('answers work permission only when the country is named', () => {
    expect(answer('Are you legally authorized to work in India?')).toMatchObject({ value: 'Yes', sure: false })
    expect(answer('Are you authorized to work in the US?')).toMatchObject({ value: 'No' })
    expect(answer('Will you require visa sponsorship to work in India?')).toMatchObject({ value: 'No' })
    expect(answer('Will you now or in the future require sponsorship to work in the United States?')).toMatchObject({ value: 'Yes' })
    expect(answer('Do you have the right to work in India without sponsorship?')).toMatchObject({ value: 'Yes' })
    expect(answer('Do you have Right to Work in the country of this role without sponsorship?').do).toBe('leave')
    expect(answer('Are you authorized to work in India?', { ...ASHA, workCountries: '' }).do).toBe('leave')
  })

  it.each([
    ['How did you hear about us?', 'JobScoop', 'Old Co', true],
    ['How did you hear about us?', 'A friend at Old Co', 'Old Co', false],
    ['What is your PIN code?', '500001', 'Old Co', true],
    ['What is your PIN code?', '500001', undefined, false], // saved by the first version
    ['Why this role?', 'I like it', 'Old Co', false],
    ['What do you build?', 'Things like Now Co makes', 'Old Co', false],
    ['What do you build?', 'Tools for Old Co', 'Old Co', false],
    ['Have you worked here before?', 'No', 'Old Co', false],
    ['Your story', 'word '.repeat(60), 'Old Co', false],
  ])('a saved answer to "%s" (%s, saved at %s) is sure: %s', (question, text, company, sure) => {
    const saved = { [questionKey(question)]: { question, answer: text, company } }
    expect(answer(question, ASHA, saved)).toMatchObject({ value: text, sure })
  })

  it('uses the job\'s country only when JobScoop knows it', () => {
    const at = (label: string, jobCountry: string) => answerFor(ask(label), { details: ASHA, answers: {}, jobCountry }, { resume: true })
    expect(at('Do you require visa sponsorship?', '').do).toBe('leave')
    expect(at('Do you require visa sponsorship?', 'India')).toMatchObject({ value: 'No', sure: false })
    expect(at('Are you authorized to work in the country where this role is based?', 'India')).toMatchObject({ value: 'Yes', sure: false })
    expect(at('Will you need H-1B sponsorship?', 'India').do).toBe('leave')
    expect(at('Are you authorized to work in the EU?', 'India').do).toBe('leave')
    expect(at('Do you need sponsorship to work in the United States?', 'India')).toMatchObject({ value: 'Yes' })
  })

  it.each([
    ['What state do you live in?', 'Telangana'], ['PIN Code', '500001'], ['Preferred First Name', 'Asha'], ['How did you hear about this job?', 'Company website'], ['What city and state do you live in?', 'Hyderabad, Telangana'],
  ])('%s', (label, value) => {
    expect(answer(label, { ...ASHA, state: 'Telangana', postalCode: '500001', heardFrom: 'Company website' })).toMatchObject({ do: 'fill', value })
  })
  it.each(['Are you at least 18 years old?', 'Have you served in the military?', 'May we send you SMS updates?', 'I certify this is true and correct'])('left to the user: %s', (label) => expect(answer(label).do).toBe('yours'))

  it('uses an answer approved for this job, but never for a personal or legal question', () => {
    const with_ = (label: string) => answerFor(ask(label), { details: ASHA, answers: {}, approved: { [questionKey(label)]: 'Mine' } }, { resume: true })
    expect(with_('Why us?')).toMatchObject({ value: 'Mine', sure: true })
    for (const l of ['Gender', 'Do you agree to our terms and conditions?', 'Are you bound by a non-compete?', 'Have you ever been convicted?', 'Are you related to anyone here?', 'What is your caste?', 'Nationality']) expect(with_(l).do).toBe('yours')
  })

  it.each([
    ['Do you have 3+ years of experience in Python?', 'No'], ['Do you have at least 2 years of professional experience?', 'No'],
    ['Do you have experience with Python?', 'Yes'], ['Have you used React and SQL?', 'Yes'], ['Are you based in Hyderabad?', 'Yes'],
    ['Are you currently located in the United States?', 'No'], ['Are you currently living in India?', 'Yes'],
  ])('answers truthfully, please check: %s %s', (label, value) => {
    expect(answer(label, { ...ASHA, skills: 'Python, React, SQL' }, {}, { kind: 'radio', options: ['Yes', 'No'] })).toMatchObject({ do: 'fill', value, sure: false })
  })
  it.each([
    'Do you have experience with Kafka?', 'Have you used Python and Kafka?', 'Do you have professional experience with Python?', 'Do you have strong Python experience in production?',
    'Do you have 1-3 years of experience?', 'Are you proficient in Go?', 'Are you based in Pune?', 'Do you have experience leading a team?',
  ])('never says yes just to pass: %s', (label) => {
    expect(answer(label, { ...ASHA, skills: 'Python, React, SQL' }, {}, { kind: 'radio', options: ['Yes', 'No'] }).do).toBe('leave')
  })
  it('does not call all your years "years of one skill"', () => {
    const three = { ...ASHA, yearsExperience: '3', skills: 'Python' }
    const yn = { kind: 'radio' as const, options: ['Yes', 'No'] }
    expect(answer('Do you have 2+ years of experience?', three, {}, yn)).toMatchObject({ value: 'Yes', sure: false })
    expect(answer('Do you have 2+ years of experience in Python?', three, {}, yn).do).toBe('leave')
    expect(answer('Do you have more than 3 years of experience?', three, {}, yn).do).toBe('leave')
    expect(answer('Do you have 2+ years of experience?', { ...ASHA, yearsExperience: '' }, {}, yn).do).toBe('leave')
  })

  it('leaves a question empty when the detail is missing', () => {
    expect(answer('GitHub URL', EMPTY)).toMatchObject({ do: 'leave', note: 'Add your GitHub link in Settings' })
  })
})

describe('picking an option', () => {
  it('needs one clear match', () => {
    expect(pickOption(['Yes', 'No'], 'yes')).toBe(0)
    expect(pickOption(['India +91', 'Indonesia +62'], 'India')).toBe(0)
    expect(pickOption(['Yes, now', 'Yes, later', 'No'], 'Yes')).toBe(-1)
    expect(pickOption(['Hyderabad, Sindh, Pakistan', 'Hyderabad, Telangana, India'], 'Hyderabad', 'India')).toBe(1)
    expect(pickOption(['Hyderabad, Sind, PAK', 'Hyderabad, Telangana, IND'], 'Hyderabad', 'India')).toBe(1)
    expect(pickOption(['1 month', '2 months'], '30 days')).toBe(-1)
  })
})

describe('filling', () => {
  beforeEach(() => vi.useRealTimers())

  it('fills a Lever form, keeps typed text, and leaves personal questions alone', async () => {
    page('lever')
    const phone = document.querySelector<HTMLInputElement>('[name="phone"]')!
    phone.value = '+91 11111 11111'
    let sent = 0
    document.addEventListener('submit', () => sent++)
    const rows = (await fillForm(document, { ...store, details: { ...ASHA, city: '' } }))!
    expect(document.querySelector<HTMLInputElement>('[name="name"]')!.value).toBe('Asha Example')
    expect(document.querySelector<HTMLInputElement>('[name="urls[GitHub]"]')!.value).toBe(ASHA.github)
    expect(phone.value).toBe('+91 11111 11111')
    expect(rowOf(rows, 'Phone').status).toBe('kept')
    expect(rowOf(rows, 'Email').status).toBe('filled')
    expect(rowOf(rows, 'Resume/CV')).toMatchObject({ status: 'needs', note: 'Add your resume in Settings' })
    expect(rowOf(rows, 'Current company').status).toBe('needs')
    expect(rowOf(rows, 'What gender do you identify as?').status).toBe('yours')
    expect(document.querySelectorAll(':checked:not(option)').length).toBe(0)
    expect(sent).toBe(0)
  })

  it('uses the city search of Lever, which listens for a key press', async () => {
    page('lever')
    const box = document.querySelector<HTMLInputElement>('.location-input')!
    const list = document.querySelector<HTMLElement>('.dropdown-results')!
    box.addEventListener('keydown', () => setTimeout(() => {
      list.innerHTML = '<div>Hyderabad, Sind, PAK</div><div>Hyderabad, Telangana, IND</div>'
    }, 50))
    list.addEventListener('mousedown', (e) => { box.value = (e.target as HTMLElement).textContent; list.innerHTML = '' })
    const rows = (await fillForm(document, store))!
    expect(rowOf(rows, 'Current location')).toMatchObject({ status: 'check', value: 'Hyderabad, Telangana, IND' })
  })

  it('says so when the page changes an answer afterwards', async () => {
    document.body.innerHTML = '<form><input type="file"><label for="email">Email</label><input id="email" type="email" required></form>'
    const box = document.querySelector<HTMLInputElement>('#email')!
    let times = 0
    box.addEventListener('blur', () => { if (++times < 3) setTimeout(() => { box.value = '' }, 100) })
    expect(rowOf((await fillForm(document, store))!, 'Email').status).toBe('needs')
  })

  it('writes again when the page resets an answer once', async () => {
    document.body.innerHTML = '<form><input type="file"><label for="email">Email</label><input id="email" type="email" required></form>'
    const box = document.querySelector<HTMLInputElement>('#email')!
    box.addEventListener('blur', () => { box.value = '' }, { once: true })
    expect(rowOf((await fillForm(document, store))!, 'Email')).toMatchObject({ status: 'filled', value: ASHA.email })
  })

  it('puts only the number in a number box that names the unit', () => {
    expect(forNumberBox('10 LPA', 'Expected salary (in LPA)')).toBe('10')
    expect(forNumberBox('10 LPA', 'Expected salary in INR')).toBe('10 LPA')
  })

  it('refuses to click anything that could send the form', () => {
    document.body.innerHTML = `<form><button id="a" type="submit">Yes</button><button id="b">Yes</button><input id="c" type="submit">
      <button id="d" type="button">Submit application</button><a id="e" href="#">Yes</a><button id="f" type="button">Yes</button></form>`
    for (const id of 'abcde') expect(() => safeClick(document.getElementById(id)!)).toThrow()
    expect(() => safeClick(document.getElementById('f')!)).not.toThrow()
  })
})

it('reads a JobScoop profile and invents nothing', () => {
  const d = fromProfile(readFileSync('../profile.example/profile.yaml', 'utf8'))
  expect(d).toMatchObject({ firstName: 'Asha', lastName: 'Example', city: 'Hyderabad', gradYear: '2026', cgpa: '8.4', degree: 'B.Tech', fieldOfStudy: 'Computer Science' })
  expect(d.email).toBeUndefined()
  expect(d.country).toBeUndefined()
  expect(() => fromProfile('- just a list')).toThrow()
})
