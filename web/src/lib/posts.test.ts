import { describe, expect, it } from 'vitest'
import type { Feed, Job } from '../types'
import { boardUrl, levelSearch, lookupCompany, parsePost, searchLinks, searchPlaces, type IndexRow } from './posts'
import { normalizeProfile } from './profile'

const job = (id: string, company_id: string, title: string) =>
  ({ id, company_id, title, type: 'full_time', locations: ['Bengaluru'], remote: 'onsite', remote_scope: 'unknown', apply_url: 'https://x', first_seen_at: '2026-12-21T00:00:00Z', last_seen_at: '2026-12-21T00:00:00Z', is_repost: false, baseline: false, verified: true, source: 'ashby', shard: 0 }) as Job

const feed: Feed = {
  generated_at: '2026-12-21T12:00:00Z',
  window_days: 7,
  count: 3,
  companies: { 'kitepay.in': { name: 'Kitepay', ats: 'ashby', ats_linked: true }, 'tidewell.io': { name: 'Tidewell', ats: 'greenhouse', ats_linked: true } },
  jobs: [job('1', 'kitepay.in', 'Backend Engineer'), job('2', 'kitepay.in', 'Product Designer'), job('3', 'tidewell.io', 'Data Engineer')],
}
const index: IndexRow[] = [
  ['kitepay.in', 'Kitepay', 'ashby', 'kitepay'],
  ['tidewell.io', 'Tidewell', 'greenhouse', 'tidewell'],
  ['quietco.dev', 'Quiet Co', 'lever', 'quietco'],
]

const keywords = (url: string) => new URL(url).searchParams.get('keywords')

describe('search links', () => {
  const make = (d: object) => normalizeProfile({ roles: { primary: ["Founder's Office"] }, ...d }).profile

  it('builds LinkedIn and X searches from the profile, newest first', () => {
    const { profile } = normalizeProfile({ roles: { primary: ['Backend Engineer'] }, locations: { preferred: ['Hyderabad', 'Remote'] } })
    const links = searchLinks(profile)
    expect(links.map((l) => `${l.site} ${l.role}`)).toEqual(['linkedin Backend Engineer', 'x Backend Engineer'])
    const u = new URL(links[0].url)
    expect(u.origin + u.pathname).toBe('https://www.linkedin.com/search/results/content/')
    expect(u.searchParams.get('keywords')).toBe(`("we're hiring" OR "we are hiring" OR "I'm hiring") "Backend Engineer" (Hyderabad OR Remote)`)
    expect(u.searchParams.get('sortBy')).toBe('"date_posted"')
    expect(u.searchParams.get('datePosted')).toBe('"past-24h"')
    expect(links[0].url).not.toMatch(/[ +"']/) // every space and quote is encoded
    expect(new URL(links[1].url).searchParams.get('f')).toBe('live')
    expect(searchLinks(null)).toHaveLength(2)
  })

  // The owner added "Founder's Office" to a profile that already had several roles, and no link
  // changed: only the first four roles were used (three on X).
  it("gives Founder's Office its own links, however many roles come before it", () => {
    const before = { primary: ['Software Engineer', 'AI Engineer', 'Backend Engineer'], also_fine: ['Full Stack Engineer', 'Data Engineer'] }
    const roles = (r: object) => searchLinks(normalizeProfile({ roles: r }).profile)
    const added = roles({ ...before, primary: [...before.primary, "Founder's Office"] })
    const theirs = added.filter((l) => l.role === "Founder's Office")
    expect(theirs.map((l) => l.site)).toEqual(['linkedin', 'x'])
    expect(keywords(theirs[0].url)).toContain(`("Founder's Office" OR "Founders Office")`)
    expect(added.length).toBe(roles(before).length + 2)
    // Also in the other two role lists, and as a role nobody planned for.
    expect(roles({ ...before, also_fine: [...before.also_fine, "Founder's Office"] }).some((l) => l.role === "Founder's Office")).toBe(true)
    expect(roles({ ...before, only_if_fresher_friendly: ['Community Lead'] }).some((l) => l.role === 'Community Lead')).toBe(true)
  })

  it('follows every place, by all its names, and the choices above the links', () => {
    const p = make({ locations: { preferred: ['Hyderabad', 'Bengaluru', 'Delhi'], open_to_relocate: ['India'] } })
    expect(searchPlaces(p)).toEqual(['Hyderabad', 'Bengaluru', 'Delhi', 'India'])
    expect(keywords(searchLinks(p)[0].url)).toContain('(Hyderabad OR Bengaluru OR Bangalore OR Delhi OR "New Delhi" OR NCR OR "Delhi NCR" OR India)')
    const one = searchLinks(p, { place: 'Bengaluru', days: 7, entry: true })[0].url
    expect(keywords(one)).toMatch(/"entry level" OR intern\) \(Bengaluru OR Bangalore\)$/)
    expect(new URL(one).searchParams.get('datePosted')).toBe('"past-week"')
  })

  it('uses the right words for the level', () => {
    expect(levelSearch(make({ types_wanted: ['internship'] }))?.label).toBe('internships')
    expect(levelSearch(make({ types_wanted: ['full_time'] }))?.words).not.toContain('intern')
    expect(levelSearch(make({ experience: ['Engineer, Acme, 3 years'] }))).toBeNull()
  })
})

describe('reading a pasted post', () => {
  it('finds company, role and an ATS link', () => {
    const p = parsePost("🚀 We're hiring a Founding Backend Engineer at Kitepay! Remote (India). Apply: https://jobs.ashbyhq.com/kitepay/123")
    expect(p.companies[0]).toBe('Kitepay')
    expect(p.role).toBe('Founding Backend Engineer')
    expect(p.boards).toEqual([{ ats: 'ashby', slug: 'kitepay' }])
    expect(p.source).toBe('other')
  })
  it('reads "X is hiring" and a company website', () => {
    const p = parsePost('Quiet Co is hiring! Looking for a Data Engineer. See careers.quietco.dev/jobs')
    expect(p.companies).toContain('Quiet Co')
    expect(p.role).toBe('Data Engineer')
    const q = parsePost('Tidewell is hiring https://careers.tidewell.io/open-roles')
    expect(q.domains).toEqual(['tidewell.io'])
  })
  it('uses the words in a LinkedIn post link', () => {
    const p = parsePost('https://www.linkedin.com/posts/jane-doe_hiring-backend-engineer-activity-7212345678901234567-AbCd')
    expect(p.source).toBe('linkedin')
    expect(p.url).toContain('linkedin.com/posts')
    expect(p.role?.toLowerCase()).toContain('backend engineer')
  })
  it('reads role lines and X handles', () => {
    const p = parsePost('Role: ML Engineer\nDM me! @tidewellhq https://x.com/someone/status/1')
    expect(p.role).toBe('ML Engineer')
    expect(p.companies).toContain('tidewellhq')
    expect(p.source).toBe('x')
  })
})

describe('looking the company up', () => {
  it('finds the company and its matching careers-page role', () => {
    const r = lookupCompany(parsePost('We are hiring a Backend Engineer at Kitepay'), index, feed)
    expect(r.companyId).toBe('kitepay.in')
    expect(r.jobs.map((j) => j.id)).toEqual(['1'])
    expect(r.otherJobs).toBe(1)
  })
  it('matches by board link even when the name is missing', () => {
    const r = lookupCompany(parsePost('Apply here https://boards.greenhouse.io/tidewell/jobs/9 for Data Engineer'), index, feed)
    expect(r.companyId).toBe('tidewell.io')
    expect(r.jobs[0].title).toBe('Data Engineer')
  })
  it('knows a listed company without fresh jobs, and an unknown one', () => {
    const quiet = lookupCompany(parsePost('Quiet Co is hiring a Backend Engineer'), index, feed)
    expect(quiet.inList).toBe(true)
    expect(quiet.jobs).toEqual([])
    const none = lookupCompany(parsePost('Nobody Labs is hiring a Backend Engineer'), index, feed)
    expect(none.inList).toBe(false)
    expect(none.name).toBe('Nobody Labs')
  })
  it('falls back to feed companies when the index is not loaded', () => {
    expect(lookupCompany(parsePost('Tidewell is hiring'), [], feed).companyId).toBe('tidewell.io')
  })
  it('builds board links', () => {
    expect(boardUrl('lever', 'quietco')).toBe('https://jobs.lever.co/quietco')
    expect(boardUrl('workday', 'x')).toBeNull()
  })
})
