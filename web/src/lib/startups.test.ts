import { describe, expect, it } from 'vitest'
import sample from '../../sample-data/startups.json'
import { EMPTY_PROFILE, type Profile } from './profile'
import { applyProfile, byAge, DEFAULT_STARTUP_FILTERS, filterStartups, jobsOf, money, nameKey, newSince, prefersIndia, rankStartups, type Startup, type StartupsFile, plainAmount } from './startups'
import type { Feed } from '../types'

const data = sample as StartupsFile
const list = data.startups as Startup[]
const profile = (p: Partial<Profile>): Profile => ({ ...EMPTY_PROFILE, ...p })

describe('startups sample', () => {
  it('is fictional, complete and email-free', () => {
    expect(data.count).toBe(list.length)
    expect(JSON.stringify(data)).not.toMatch(/@/)
    for (const s of list) expect(s.one_liner).toMatch(/fictional sample/)
  })
})

describe('never-hidden list', () => {
  it('turns hidden off for names in skip_as_hidden, whatever the score', () => {
    const p = profile({ company_preferences: { ...EMPTY_PROFILE.company_preferences, skip_as_hidden: ['Ledgerline Pvt Ltd'] } })
    const out = applyProfile(list, p)
    const l = out.find((s) => s.name === 'Ledgerline')!
    expect(l.hidden).toBe(false)
    expect(l.hidden_reasons).toContain('on your never-hidden list')
    expect(out.find((s) => s.name === 'Docsmith')!.hidden).toBe(true)
    expect(applyProfile(list, null)).toBe(list)
  })
  it('matches names loosely', () => {
    expect(nameKey('Foo Technologies Pvt. Ltd.')).toBe('foo')
  })
})

describe('filters and ranking', () => {
  it('filters by hidden, place, stage, hiring and text', () => {
    expect(filterStartups(list, { ...DEFAULT_STARTUP_FILTERS, hiddenOnly: true }).map((s) => s.name)).toEqual(['Ledgerline', 'Docsmith', 'Pipewise'])
    const all = DEFAULT_STARTUP_FILTERS
    expect(filterStartups(list, all)).toHaveLength(list.length) // nothing is left out by default
    expect(filterStartups(list, { ...all, places: ['India'] })).toHaveLength(3)
    expect(filterStartups(list, { ...all, places: ['India', 'US'] }).length).toBeGreaterThan(3)
    const yc = [{ ...list[0], batch: 'YC W25', location: 'Bangalore, KA, India' }, list[1]]
    expect(filterStartups(yc, { ...all, yc: true })).toHaveLength(1)
    expect(filterStartups(yc, { ...all, yc: true, places: ['Bengaluru'] })).toHaveLength(1)
    expect(filterStartups(yc, { ...all, yc: true, places: ['US', 'Pune'] })).toHaveLength(0)
    expect(filterStartups(list, { ...all, stage: 'seed' }).map((s) => s.name)).toEqual(['Ledgerline'])
    expect(filterStartups(list, { ...all, hiringOnly: true }).map((s) => s.name)).toEqual(['Docsmith', 'Pipewise'])
    expect(filterStartups(list, { ...all, query: 'insur' }).map((s) => s.name)).toEqual(['Docsmith'])
  })
  it('puts India first when her places are in India', () => {
    const p = profile({ locations: { preferred: ['Remote', 'Hyderabad'], open_to_relocate: ['India'], relocate_if_pay_at_least: '' } })
    expect(prefersIndia(p)).toBe(true)
    expect(prefersIndia(null)).toBe(false)
    const ranked = rankStartups(list, p).map((s) => s.name)
    expect(ranked.slice(0, 3)).toEqual(['Ledgerline', 'Docsmith', 'Pipewise'])
    expect(ranked.at(-1)).toBe('Quietco') // not hidden, not in India
  })
})

describe('helpers', () => {
  it('formats money', () => {
    expect(money(1_500_000)).toBe('$1.5M')
    expect(money(120_000_000)).toBe('$120M')
    expect(money(175_000)).toBe('$175K')
    expect(money(undefined)).toBe('')
  })
  it('finds a startup’s jobs only by a domain we check, not by a name match', () => {
    const feed = { jobs: [{ id: 'a', company_id: 'foo.ai' }, { id: 'b', company_id: 'bar.com' }] } as unknown as Feed
    const s = { ...list[0], id: 'foo.ai' }
    expect(jobsOf(s, feed).map((j) => j.id)).toEqual(['a'])
    expect(jobsOf({ ...s, id: 'app.bar.com', company_id: 'bar.com' }, feed).map((j) => j.id)).toEqual(['b'])
    expect(jobsOf({ ...s, board: { ats: 'lever', slug: 'foo', matched_by: 'name' } }, feed)).toEqual([])
  })
})

describe('sections by age', () => {
  const now = new Date('2026-12-22T12:00:00Z')
  const at = (id: string, first_seen_at: string, baseline = false) => ({ ...list[0], id, first_seen_at, baseline }) as Startup
  it('splits into today, this week and older, and keeps every startup', () => {
    const all = [at('old', '2026-11-01T01:00:00Z'), at('older', '2026-10-01T01:00:00Z'), at('new', '2026-12-22T01:30:00Z'), at('mid', '2026-12-18T01:30:00Z'), at('bulk', '2026-12-22T01:30:00Z', true)]
    const s = byAge(all, now, newSince, (x) => x.first_seen_at)
    expect(s.today.map((x) => x.id)).toEqual(['new'])
    expect(s.week.map((x) => x.id)).toEqual(['mid'])
    // a list read for the first time is not news, but it is kept, newest first
    expect(s.older.map((x) => x.id)).toEqual(['bulk', 'old', 'older'])
  })
  it('treats a missing date as older', () => {
    expect(byAge([{ added: null }], now, (x) => x.added).older).toHaveLength(1)
  })
})

it('writes amounts out in plain words', () => {
  expect(['Rs 20 Cr', '₹81.99 crore', '$27 Mn', '$45M', '$1.2 bn'].map(plainAmount)).toEqual(['₹20 crore', '₹81.99 crore', '$27 million', '$45 million', '$1.2 billion'])
})
