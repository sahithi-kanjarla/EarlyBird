import { describe, expect, it } from 'vitest'
import type { Job } from '../types'
import { EMPTY_PROFILE } from './profile'
import { bestNew, scoreAll, spread } from './rank'

const now = new Date('2026-12-24T12:00:00Z')
const job = (id: string, title: string, days: number, o: Partial<Job> = {}) =>
  ({ id, company_id: o.company_id ?? id, title, type: 'full_time', locations: ['Pune, India'], remote: 'onsite', remote_scope: 'unknown', apply_url: 'x', posted_at: new Date(now.getTime() - days * 86_400_000).toISOString(), first_seen_at: now.toISOString(), last_seen_at: now.toISOString(), is_repost: false, baseline: false, verified: true, source: 'x', shard: 0, ...o }) as Job

describe('the best jobs on the Overview', () => {
  const none = () => false
  it('shows a visitor without a profile new jobs that take beginners, newest first', () => {
    const jobs = [job('a', 'Sales Associate', 1, { level: 'entry' }), job('b', 'Support Intern', 2, { type: 'internship' }), job('c', 'Accountant', 1, { exp_min: 0 }), job('d', 'Director', 1), job('e', 'Old Intern', 9, { type: 'internship' })]
    const got = bestNew(jobs, scoreAll(jobs, {}, null, {}, now), false, none, now)
    expect(got.map((j) => j.id)).toEqual(['c', 'b'])
  })
  it('puts good recent matches before better but older ones, and leaves out what was applied to', () => {
    const p = { ...EMPTY_PROFILE, roles: { ...EMPTY_PROFILE.roles, primary: ['Accountant'], also_fine: ['HR Associate'] }, locations: { ...EMPTY_PROFILE.locations, preferred: ['Pune'] } }
    const jobs = [job('old', 'Accountant', 10), job('new', 'HR Executive', 1, { exp_min: 0 }), job('weak', 'HR Manager', 1), job('sent', 'Accountant', 1), job('other', 'Designer', 1)]
    const got = bestNew(jobs, scoreAll(jobs, {}, p, {}, now), true, (id) => id === 'sent', now)
    expect(got.map((j) => j.id)).toEqual(['new', 'old', 'weak'])
  })
  it('does not let one company fill the list', () => {
    const jobs = ['1', '2', '3'].map((n) => job(n, 'X', 1, { company_id: 'big' })).concat(job('4', 'Y', 1))
    expect(spread(jobs, 2).map((j) => j.id)).toEqual(['1', '2', '4', '3'])
  })
})
