import { beforeEach, describe, expect, it, vi } from 'vitest'
import { educationDate, monthYear } from '../src/education.ts'
import { addDrafts, within } from '../src/fill.ts'
import { answerFor } from '../src/match.ts'
import { findForm, scan } from '../src/scan.ts'
import { EMPTY, type Details, type Question } from '../src/types.ts'

const ASHA: Details = { ...EMPTY, firstName: 'Asha', email: 'asha@example.com', eduStart: 'Aug 2022', eduEnd: 'June 2026', gradYear: '2026' }
const form = (html: string): Question[] => {
  document.body.innerHTML = `<form><label for="cv">Resume</label><input type="file" id="cv"><label for="em">Email</label><input id="em" type="email">${html}</form>`
  return scan(findForm(document)!)
}
const box = (label: string, attrs = 'type="text"', wrap = 'education') => form(`<div class="${wrap}"><label for="x">${label}</label><input id="x" ${attrs}></div>`).find((q) => q.label === label)!
const value = (q: Question, d = ASHA) => { const a = educationDate(q, d); return a && ('value' in a ? a.value : a) }

beforeEach(() => vi.restoreAllMocks())

describe('dates of the course', () => {
  it('reads a month only when it is there', () => {
    expect(monthYear('Aug 2022')).toEqual({ month: 8, year: 2022 })
    expect(monthYear('06/2026')).toEqual({ month: 6, year: 2026 })
    expect(monthYear('2026-06')).toEqual({ month: 6, year: 2026 })
    for (const s of ['2022', '13/2022', 'Foo 2022', '']) expect(monthYear(s)).toBeNull()
  })
  it('fits what the box wants', () => {
    expect(value(box('Start date month'))).toBe('August')
    expect(value(box('End date year', 'type="number"'))).toBe('2026')
    expect(value(box('End month', 'type="number"'))).toBe('6')
    expect(value(box('End date', 'type="month"'))).toBe('2026-06')
    expect(value(box('From', 'placeholder="MM/YYYY"'))).toBe('08/2022')
    expect(value(box('Start date', 'type="date"'))).toEqual({ missing: 'eduStart' })
    expect(value(box('Graduation date', '', 'other'))).toBe('June 2026')
  })
  it('leaves jobs and other questions alone', () => {
    expect(value(box('Start date', '', 'work'))).toBeNull()
    expect(value(box('When can you start?', '', 'other'))).toBeNull()
    expect(value(box('Earliest start date', '', 'other'))).toBeNull()
    expect(value(box('School'))).toBeNull()
  })
  it('asks when the month is not known, and never guesses one', () => {
    expect(value(box('Start date month'), { ...ASHA, eduStart: '' })).toEqual({ missing: 'eduStart' })
    expect(value(box('End date year'), { ...ASHA, eduEnd: '' })).toBe('2026')
  })
})

describe('email by other names', () => {
  it.each(['Email ID', 'E-mail', 'Personal Email Address', 'Enter your email', 'Email address for communication', 'Primary email'])('%s', (label) => {
    expect(answerFor(box(label), { details: ASHA, answers: {}, company: '' } as never, { resume: true })).toMatchObject({ do: 'fill', value: 'asha@example.com' })
  })
  it('is not the email of someone else', () => {
    for (const label of ["Referrer's email", 'Manager email address']) expect(answerFor(box(label), { details: ASHA, answers: {}, company: '' } as never, { resume: true })).not.toMatchObject({ do: 'fill' })
  })
})

describe('drafts on the form', () => {
  it('go into empty written questions only', async () => {
    const qs = form('<label for="w">Why us?</label><textarea id="w"></textarea><label for="d">Describe a bug</label><textarea id="d">mine</textarea><label for="g">Gender</label><input id="g">')
    const id = (l: string) => qs.find((q) => q.label === l)!.id
    const done = await addDrafts(findForm(document)!, [{ id: id('Why us?'), answer: 'Because.' }, { id: id('Describe a bug'), answer: 'AI' }, { id: id('Gender'), answer: 'AI' }, { id: 'nope', answer: 'AI' }])
    expect(done).toEqual([{ id: id('Why us?'), value: 'Because.' }])
    expect((document.getElementById('d') as HTMLTextAreaElement).value).toBe('mine')
    expect((document.getElementById('g') as HTMLInputElement).value).toBe('')
  })
  it('are cut after a sentence, or left out', () => {
    expect(within('One. Two is longer.', 10)).toBe('One.')
    expect(within('No end in sight here', 10)).toBe('')
    expect(within('Fine', -1)).toBe('Fine')
  })
})
