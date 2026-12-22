import { describe, expect, it } from 'vitest'
import sample from '../../sample-data/startups.json'
import { EMPTY_PROFILE, type Profile } from './profile'
import { applyProfile, DEFAULT_STARTUP_FILTERS, filterStartups, jobsOf, money, nameKey, prefersIndia, rankStartups, type Startup, type StartupsFile } from './startups'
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
  it('shows hidden ones by default and filters by place, stage, hiring and text', () => {
    expect(filterStartups(list, DEFAULT_STARTUP_FILTERS).map((s) => s.name)).toEqual(['Ledgerline', 'Docsmith', 'Pipewise'])
    const all = { ...DEFAULT_STARTUP_FILTERS, hiddenOnly: false }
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
