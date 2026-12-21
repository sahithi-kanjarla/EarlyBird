import { describe, expect, it } from 'vitest'
import type { Job } from '../types'
import { DEFAULT_FILTERS, filterJobs, matchesLocation } from './filter'
import { ageLabel, isFresh } from './fresh'

const NOW = new Date('2026-12-21T14:00:00Z')

function job(over: Partial<Job> = {}): Job {
  return {
    id: 'ashby:acme:1',
    company_id: 'acme.com',
    title: 'Backend Engineer',
    type: 'full_time',
    locations: ['Bengaluru'],
    remote: 'onsite',
    remote_scope: 'unknown',
    apply_url: 'https://jobs.ashbyhq.com/acme/1',
    posted_at: '2026-12-21T11:00:00Z',
    first_seen_at: '2026-12-21T12:00:00Z',
    last_seen_at: '2026-12-21T14:00:00Z',
    is_repost: false,
    baseline: false,
    verified: true,
    verify_reasons: [],
    source: 'ashby',
    ...over,
  }
}

describe('freshness (same rules as pipeline/freshness.py)', () => {
  it('uses the ATS date for the label', () => {
    expect(ageLabel(job(), NOW)).toBe('3h ago')
  })
  it('baseline jobs need an ATS date within the window', () => {
    expect(isFresh(job({ baseline: true, posted_at: '2026-12-18T00:00:00Z' }), 24, NOW)).toBe(false)
    expect(isFresh(job({ baseline: true, posted_at: undefined }), 24, NOW)).toBe(false)
    expect(isFresh(job({ baseline: true }), 24, NOW)).toBe(true)
  })
  it('reposts are never fresh', () => {
    expect(isFresh(job({ is_repost: true }), 24, NOW)).toBe(false)
  })
  it('later sightings without an ATS date use first_seen_at', () => {
    const j = job({ posted_at: undefined, first_seen_at: '2026-12-20T20:00:00Z' })
    expect(isFresh(j, 24, NOW)).toBe(true)
    expect(ageLabel(j, NOW)).toBe('18h ago')
  })
})

describe('filters', () => {
  const companies = { 'acme.com': { name: 'Acme', ats: 'ashby', ats_linked: true } }
  const jobs = [
    job(),
    job({ id: 'b', title: 'Design Intern', type: 'internship', locations: ['Hyderabad, India'] }),
    job({ id: 'c', title: 'SRE', locations: ['Remote'], remote: 'remote', remote_scope: 'global' }),
    job({ id: 'd', title: 'Old role', posted_at: '2026-12-19T00:00:00Z' }),
  ]
  const run = (over = {}, saved = new Set<string>(), hidden = new Set<string>()) =>
    filterJobs(jobs, companies, { ...DEFAULT_FILTERS, ...over }, saved, hidden, NOW).map((j) => j.id)

  it('defaults to fresh jobs in the last 24h', () => {
    expect(run()).toEqual(['ashby:acme:1', 'b', 'c'])
    expect(run({ hours: 168 })).toContain('d')
  })
  it('filters by type, remote, location and search', () => {
    expect(run({ type: 'internship' })).toEqual(['b'])
    expect(run({ remoteOnly: true })).toEqual(['c'])
    expect(run({ location: 'hyderabad' })).toEqual(['b'])
    expect(run({ query: 'acme sre' })).toEqual(['c'])
  })
  it('india matches Indian cities', () => {
    expect(matchesLocation(job({ locations: ['Gurugram'] }), 'India')).toBe(true)
    expect(matchesLocation(job({ locations: ['London'] }), 'India')).toBe(false)
  })
  it('hidden jobs disappear; saved view shows only saved', () => {
    expect(run({}, new Set(), new Set(['b']))).not.toContain('b')
    expect(run({ show: 'saved' }, new Set(['d']))).toEqual(['d'])
  })
})
