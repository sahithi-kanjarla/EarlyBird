import { describe, expect, it } from 'vitest'
import type { CompanyInfo, Job } from '../types'
import { describe as remember, effectOn, type Reason } from './notForMe'
import { EMPTY_PROFILE, type Profile } from './profile'
import { scoreAll } from './rank'

const NOW = new Date('2026-12-21T14:00:00Z')
const job = (id: string, title: string, over: Partial<Job> = {}): Job => ({
  id, title, company_id: `${id}.com`, type: 'full_time', locations: ['Pune, India'], remote: 'onsite', remote_scope: 'unknown', apply_url: 'https://x.test', first_seen_at: NOW.toISOString(), last_seen_at: NOW.toISOString(), is_repost: false, baseline: false, verified: true, source: 'ashby', shard: 0, ...over,
})
const no = (j: Job, reason: Reason | null) => remember(j, undefined, reason, NOW)

describe('not for me', () => {
  it('a company stays out; others are untouched', () => {
    const items = [no(job('a', 'Backend Engineer', { company_id: 'acme.com' }), 'company')]
    expect(effectOn(job('b', 'AI Engineer', { company_id: 'acme.com' }), items).block).toMatch(/no to this company/)
    expect(effectOn(job('c', 'Backend Engineer'), items)).toEqual({ points: 0, block: null, why: [] })
  })
  it('a role moves similar roles down, more each time, and never all software', () => {
    const one = [no(job('a', 'Data Engineer'), 'role')]
    const three = [...one, no(job('b', 'Big Data Engineer'), 'role'), no(job('c', 'Data Platform Engineer'), 'role'), no(job('d', 'ETL Developer'), 'role')]
    const next = job('x', 'Senior Data Engineer')
    expect(effectOn(next, one).points).toBe(-5)
    expect(effectOn(next, three).points).toBe(-15)
    expect(effectOn(next, one).why[0]).toMatch(/1 Data engineering role/)
    expect(effectOn(job('y', 'Data Engineer'), one).points).toBe(-20) // the very same title
    expect(effectOn(job('z', 'Software Engineer'), [no(job('a', 'Backend Engineer'), 'role')]).points).toBe(0)
  })
  it('a place counts only when the job is nowhere else, under any of its names', () => {
    const items = [no(job('a', 'Backend Engineer', { locations: ['Gurgaon, India'] }), 'place')]
    expect(effectOn(job('b', 'AI Engineer', { locations: ['Gurugram'] }), items).points).toBe(-8)
    expect(effectOn(job('c', 'AI Engineer', { locations: ['Gurugram', 'Pune'] }), items).points).toBe(0)
    expect(effectOn(job('d', 'AI Engineer', { locations: ['Gurugram'], remote: 'remote' }), items).points).toBe(0)
  })
  it('too senior: the same years or more, or the same level', () => {
    const two = [no(job('a', 'Backend Engineer', { exp_min: 2 }), 'senior')]
    expect(effectOn(job('b', 'AI Engineer', { exp_min: 2 }), two).points).toBe(-8)
    expect(effectOn(job('c', 'AI Engineer', { exp_min: 1 }), two).points).toBe(0)
    expect(effectOn(job('d', 'AI Engineer'), two).points).toBe(0) // unknown is not senior
    expect(effectOn(job('e', 'SDE 2'), [no(job('f', 'Software Engineer II'), 'senior')]).points).toBe(-8)
  })
  it('pay: only when both jobs state it', () => {
    const inr = (max: number) => ({ salary: { max, currency: 'INR', interval: 'year' } })
    const items = [no(job('a', 'Backend Engineer', inr(800_000)), 'pay')]
    expect(effectOn(job('b', 'AI Engineer', inr(700_000)), items).points).toBe(-15)
    expect(effectOn(job('c', 'AI Engineer', inr(1_500_000)), items).points).toBe(0)
    expect(effectOn(job('d', 'AI Engineer'), items).points).toBe(0)
  })
  it('changes the ranking, and undoing restores it exactly', () => {
    const p: Profile = { ...EMPTY_PROFILE, roles: { ...EMPTY_PROFILE.roles, primary: ['Data Engineer', 'AI Engineer'] } }
    const jobs = [job('a', 'Data Engineer'), job('b', 'AI Engineer', { company_id: 'acme.com' })]
    const c: Record<string, CompanyInfo> = {}
    const before = scoreAll(jobs, c, p, {}, NOW, [])
    const items = [no(job('z', 'Data Engineer'), 'role'), no(job('y', 'X', { company_id: 'acme.com' }), 'company')]
    const after = scoreAll(jobs, c, p, {}, NOW, items)
    expect(after.get('a')!.match!.score).toBeLessThan(before.get('a')!.match!.score)
    expect(after.get('b')!.match).toMatchObject({ ok: false, whyNot: 'you said no to this company' })
    expect(scoreAll(jobs, c, p, {}, NOW, [])).toEqual(before)
  })
})
