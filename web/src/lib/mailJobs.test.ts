import { describe, expect, it } from 'vitest'
import type { Feed, Job } from '../types'
import { cleanJobs, companyBook, mailRank, ruledOut, sameTitle, viewMailJobs, type MailJob } from './mailJobs'
import { EMPTY_PROFILE, type Profile } from './profile'

const mail = (id: string, title: string, company: string, over: Partial<MailJob> = {}): MailJob => ({
  id, title, company, place: 'Bengaluru', link: 'https://www.linkedin.com/jobs/view/1/', site: 'LinkedIn', at: '2026-12-20T10:00:00Z', direct: true, ...over,
})
const feed = {
  companies: { 'acme.com': { name: 'Acme Technologies Pvt Ltd', ats: 'ashby', ats_linked: true } },
  jobs: [{ id: 'ashby:acme:1', company_id: 'acme.com', title: 'Backend Engineer (Python)' }] as Job[],
} as unknown as Feed
const book = companyBook([['globex.com', 'Globex', 'lever', 'globex'], ['one.com', 'Twin', 'lever', 'a'], ['two.com', 'Twin', 'lever', 'b']], feed.companies)

describe('jobs from alert emails', () => {
  it('shows the careers page version of the same job, once, and suggests unknown companies', () => {
    const views = viewMailJobs(
      [
        mail('a', 'Backend Engineer - Python', 'Acme'),
        mail('b', 'Backend Engineer Python', 'ACME Technologies', { site: 'Naukri' }), // the same job from another site
        mail('c', 'Data Analyst', 'Globex'),
        mail('d', 'AI Engineer', 'Newco'),
        mail('e', 'AI Engineer', 'Newco', { site: 'Indeed', at: '2026-12-19T10:00:00Z' }),
      ],
      feed,
      book,
    )
    expect(views.map((v) => [v.kind, v.mail.id])).toEqual([['verified', 'a'], ['tracked', 'c'], ['new', 'd']])
  })
  it('is careful about names: no guessing between two companies, or by part of a name', () => {
    expect(book.find('Twin')).toBeNull()
    expect(book.find('Globex Labs')).toBeNull()
    expect(book.find('Globex Pvt. Ltd.')).toBe('globex.com')
  })
  it('the same title needs the same level', () => {
    expect(sameTitle('Senior Backend Engineer', 'Backend Engineer')).toBe(false)
    expect(sameTitle('Software Engineer II', 'Software Engineer')).toBe(false)
    expect(sameTitle('Sr. Backend Engineer', 'Senior Backend Engineer')).toBe(true)
    expect(sameTitle('Frontend Engineer', 'Backend Engineer')).toBe(false)
  })
  it('keeps only well-formed rows with https links', () => {
    expect(cleanJobs('x')).toEqual([])
    expect(cleanJobs([mail('a', 'T', 'C', { link: 'javascript:alert(1)' }), mail('b', 'T', ''), { id: 3 }, null, mail('c', 'T', 'C')]).map((j) => j.id)).toEqual(['c'])
  })
  it('uses the profile: role, level and place', () => {
    const p: Profile = { ...EMPTY_PROFILE, roles: { ...EMPTY_PROFILE.roles, primary: ['Backend Engineer'] }, locations: { ...EMPTY_PROFILE.locations, preferred: ['Bengaluru'] } }
    expect(ruledOut(mail('a', 'Backend Engineer', 'X'), p)).toBeNull()
    expect(ruledOut(mail('a', 'Senior Backend Engineer', 'X'), p)).toMatch(/senior/)
    expect(ruledOut(mail('a', 'Backend Engineer', 'X', { place: 'Chennai' }), p)).toMatch(/not in your locations/)
    expect(ruledOut(mail('a', 'Sales Manager', 'X'), p)).toMatch(/not one of your roles/)
    expect(mailRank(mail('a', 'Backend Engineer', 'X'), p)).toBe(2)
  })
})
