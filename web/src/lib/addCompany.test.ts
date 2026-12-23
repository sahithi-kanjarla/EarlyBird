import { describe, expect, it } from 'vitest'
import { alreadyChecked, checkCompanyLink, issueUrl } from './addCompany'
import type { IndexRow } from './posts'

describe('add a company', () => {
  it('accepts a company site, with or without https, and drops the query', () => {
    expect(checkCompanyLink(' acme.com ')).toEqual({ ok: true, url: 'https://acme.com', host: 'acme.com' })
    expect(checkCompanyLink('https://www.acme.co.in/careers?utm=1#x')).toMatchObject({ ok: true, url: 'https://www.acme.co.in/careers', host: 'acme.co.in' })
  })
  it('refuses job boards, scripts, local addresses and plain text', () => {
    for (const bad of ['', 'Acme Labs', 'javascript:alert(1)', 'https://localhost/x', 'http://127.0.0.1', 'https://a:b@acme.com', 'https://acme.com:81', 'https://www.linkedin.com/company/acme', 'naukri.com/acme'])
      expect(checkCompanyLink(bad).ok, bad).toBe(false)
  })
  it('knows companies we check, by board or website', () => {
    const index: IndexRow[] = [['acme.com', 'Acme', 'lever', 'acme-inc'], ['b.com', 'B', 'ashby', 'b']]
    expect(alreadyChecked('https://careers.acme.com', 'careers.acme.com', index)?.[1]).toBe('Acme')
    expect(alreadyChecked('https://jobs.lever.co/acme-inc', 'jobs.lever.co', index)?.[1]).toBe('Acme')
    expect(alreadyChecked('https://notacme.com', 'notacme.com', index)).toBeUndefined()
  })
  it('fills in the GitHub form without leaving anything unescaped', () => {
    const u = new URL(issueUrl('https://acme.com/careers', 'A & B "Labs" #1'))
    expect(u.origin + u.pathname).toBe('https://github.com/sahithi-kanjarla/EarlyBird/issues/new')
    expect(Object.fromEntries(u.searchParams)).toEqual({ template: 'add-company.yml', title: 'Add company: A & B "Labs" #1', link: 'https://acme.com/careers', company: 'A & B "Labs" #1' })
  })
})
