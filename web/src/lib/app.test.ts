import { describe, expect, it } from 'vitest'
import { jobsHref, parseRoute } from '../routes'
import type { CompanyInfo, Feed, Job, JobDetails } from '../types'
import { activeFilters, DEFAULT_FILTERS, filterJobs } from './filter'
import { isFresh } from './fresh'
import { normalizeProfile } from './profile'
import { scoreAll, withEveryCompany } from './rank'
import { rebaseFeed } from './sample'
import { perDay, summary, topCompanies } from './stats'

const files = import.meta.glob<unknown>('../../sample-data/**/*.json', { eager: true, import: 'default' })
const sample = files['../../sample-data/jobs.json'] as Feed
const NOW = new Date('2026-12-21T14:00:00Z')

describe('sample data', () => {
  const JOB_TYPES = ['full_time', 'internship', 'new_grad', 'contract', 'unknown']
  const REMOTES = ['remote', 'hybrid', 'onsite', 'unknown']
  const SCOPES = ['global', 'india', 'us_only', 'unknown']

  it('matches the Feed shape in types.ts', () => {
    expect(sample.count).toBe(sample.jobs.length)
    expect(sample.jobs.length).toBeGreaterThanOrEqual(35)
    expect(Object.keys(sample.companies).length).toBeGreaterThanOrEqual(12)
    for (const j of sample.jobs) {
      expect(JOB_TYPES).toContain(j.type)
      expect(REMOTES).toContain(j.remote)
      expect(SCOPES).toContain(j.remote_scope)
      expect(sample.companies[j.company_id]).toBeDefined()
      expect(Number.isNaN(Date.parse(j.first_seen_at))).toBe(false)
      expect(typeof j.verified).toBe('boolean')
      expect(Number.isInteger(j.shard)).toBe(true)
    }
  })

  it('has a details shard for every job', () => {
    for (const j of sample.jobs) {
      const shard = files[`../../sample-data/details/${String(j.shard).padStart(2, '0')}.json`] as Record<string, JobDetails>
      expect(shard?.[j.id]?.description).toBeTruthy()
    }
  })

  it('has every job type, Indian cities and remote roles over the last 7 days', () => {
    const types = new Set(sample.jobs.map((j) => j.type))
    expect(types).toEqual(new Set(['full_time', 'internship', 'new_grad']))
    expect(sample.jobs.some((j) => j.locations.some((l) => l.includes('Bengaluru')))).toBe(true)
    expect(sample.jobs.some((j) => j.locations.some((l) => l.includes('Hyderabad')))).toBe(true)
    expect(sample.jobs.some((j) => j.remote === 'remote')).toBe(true)
  })

  it('is rebased so ages stay the same relative to now', () => {
    const feed = rebaseFeed(sample, NOW, 12)
    expect(new Date(feed.generated_at).getTime()).toBe(NOW.getTime() - 12 * 60_000)
    const shift = (iso?: string) => (iso ? new Date(iso).getTime() : 0)
    const gap = (f: Feed, i: number) => shift(f.generated_at) - shift(f.jobs[i].posted_at ?? f.jobs[i].first_seen_at)
    expect(gap(feed, 0)).toBe(gap(sample, 0))
    expect(feed.jobs.filter((j) => isFresh(j, 24, NOW)).length).toBeGreaterThan(10)
    expect(feed.jobs.filter((j) => isFresh(j, 168, NOW)).length).toBe(sample.jobs.length - 1) // all but the repost
  })
})

describe('routes', () => {
  it('reads filter presets from the address', () => {
    const r = parseRoute('#/jobs?hours=48&loc=India&loc=Austin%2C+TX&yc=1&remote=1&type=internship&q=react')
    expect(r.page).toBe('jobs')
    expect(r.filters).toMatchObject({ hours: 48, places: ['India', 'Austin, TX'], yc: true, remoteOnly: true, type: 'internship', query: 'react' })
  })
  it('falls back to safe defaults', () => {
    expect(parseRoute('').page).toBe('today')
    expect(parseRoute('#/nope').page).toBe('today')
    expect(parseRoute('#/jobs?hours=5&type=bad').filters).toMatchObject({ hours: 24, type: 'all' })
  })
  it('opens the tracker on its saved jobs for old Saved links', () => {
    for (const old of ['#/jobs?saved', '#/saved']) {
      expect(parseRoute(old).page).toBe('tracker')
      expect(parseRoute(old).filters.show).toBe('saved')
    }
    expect(parseRoute('#/tracker').filters.show).toBe('all')
  })
  it('round-trips filters through jobsHref', () => {
    const f = { ...DEFAULT_FILTERS, hours: 168 as const, places: ['Hyderabad', 'Pune'], type: 'new_grad' as const }
    expect(parseRoute(jobsHref(f)).filters).toEqual(f)
    expect(jobsHref()).toBe('#/jobs')
  })
})

describe('dashboard stats', () => {
  const feed = rebaseFeed(sample, NOW)
  it('counts fresh jobs, India and remote', () => {
    const s = summary(feed.jobs, NOW)
    expect(s.in24h).toBe(filterJobs(feed.jobs, feed.companies, DEFAULT_FILTERS, new Set(), new Set(), NOW).length)
    expect(s.india48).toBe(filterJobs(feed.jobs, feed.companies, { ...DEFAULT_FILTERS, hours: 48, places: ['India'] }, new Set(), new Set(), NOW).length)
    expect(s.in3h).toBeLessThanOrEqual(s.in24h)
  })
  it('buckets the week by day, newest last', () => {
    const days = perDay(feed.jobs, NOW)
    expect(days).toHaveLength(7)
    expect(days[6].label).toBe('Today')
    expect(days.reduce((a, d) => a + d.count, 0)).toBe(feed.jobs.filter((j: Job) => isFresh(j, 168, NOW)).length)
  })
  it('ranks companies by fresh roles', () => {
    const top = topCompanies(feed.jobs, feed.companies, 3)
    expect(top).toHaveLength(3)
    expect(top[0].count).toBeGreaterThanOrEqual(top[1].count)
  })
  it('counts active panel filters', () => {
    expect(activeFilters(DEFAULT_FILTERS)).toBe(0)
    expect(activeFilters({ ...DEFAULT_FILTERS, places: ['India'], remoteOnly: true })).toBe(2)
  })
})

describe('product and service sections', () => {
  const j = (id: string, company_id: string) => ({ id, company_id, title: 'Software Engineer', type: 'full_time', locations: ['Hyderabad'], remote: 'onsite', remote_scope: 'unknown', skills: [], exp_min: 0, posted_at: '2026-12-24T00:00:00Z', first_seen_at: '2026-12-24T00:00:00Z' }) as unknown as Job
  const companies = { p: { name: 'P', type: 'product' }, s: { name: 'S', type: 'service' }, u: { name: 'U' } } as unknown as Record<string, CompanyInfo>
  const jobs = [j('1', 'p'), j('2', 's'), j('3', 'u')]
  const now = new Date('2026-12-24T06:00:00Z')
  const ids = (section: 'all' | 'product' | 'service' | 'unknown') => filterJobs(jobs, companies, { ...DEFAULT_FILTERS, section }, new Set(), new Set(), now).map((x) => x.id)

  it('puts every job in exactly one section', () => {
    expect([ids('product'), ids('service'), ids('unknown')]).toEqual([['1'], ['2'], ['3']])
    expect(ids('all')).toHaveLength(3)
  })
  it('keeps the section in the address', () => {
    expect(parseRoute(jobsHref({ section: 'service' })).filters.section).toBe('service')
    expect(parseRoute('#/jobs?companies=bad').filters.section).toBe('all')
  })
  it('shows service companies on the Jobs page even with "product companies only"', () => {
    const profile = normalizeProfile({ dealbreakers: { company_type: ['service'] }, company_preferences: { product_only: true } }).profile
    const scored = scoreAll(jobs, companies, profile, {}, now)
    expect(scored.get('2')?.match?.whyNot).toBe('service company')
    expect(withEveryCompany(scored).get('2')?.match?.ok).toBe(true)
    expect(withEveryCompany(scored).get('1')).toBe(scored.get('1'))
  })
})
