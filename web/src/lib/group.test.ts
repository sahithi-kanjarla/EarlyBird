import { describe, expect, it } from 'vitest'
import type { Feed, Job } from '../types'
import { asCandidate, candidates, canFill, firstTicks, pausedCompanies, suggestions } from './group'
import type { Scored } from './rank'
import { emptyTracker, type Stage, type TrackerData } from './tracker'

const job = (id: string, company_id: string, title = `Role ${id}`) => ({ id, company_id, title, locations: [], apply_url: 'https://x.example' }) as unknown as Job
const jobs = [job('lever:a:1', 'a'), job('lever:a:2', 'a'), job('ashby:b:1', 'b'), job('oracle:c:1', 'c'), job('lever:d:1', 'd')]
const feed = { jobs, companies: { a: { name: 'Acme' }, b: { name: 'Beta' }, c: { name: 'Keka Co' }, d: { name: 'Delta' } } } as unknown as Feed
const scored = (s: Record<string, number>) => new Map(Object.entries(s).map(([id, score]) => [id, { match: { ok: true, score } } as unknown as Scored]))
const track = (...items: [string, string, string, Stage][]): TrackerData => ({ ...emptyTracker(), items: Object.fromEntries(items.map(([id, title, company, stage]) => [id, { id, title, company, stage, apply_url: '', added_at: '', updated_at: '' }])) })
const all = scored({ 'lever:a:1': 90, 'lever:a:2': 40, 'ashby:b:1': 70, 'oracle:c:1': 95, 'lever:d:1': 80 })

describe('the group', () => {
  it('ticks only good matches at favourites; saved jobs wait for the user', () => {
    const list = candidates(feed, all, emptyTracker(), new Set(['ashby:b:1', 'oracle:c:1']), new Set(['a', 'c']))
    expect(list.map((c) => c.job.id)).toEqual(['lever:a:1', 'oracle:c:1', 'ashby:b:1'])
    expect([...firstTicks(list)]).toEqual(['lever:a:1'])
    expect(list[1].blocked).toMatch(/cannot fill/)
  })
  it('never offers jobs the user did not save at companies they did not pick', () => {
    expect(candidates(feed, all, emptyTracker(), new Set(), new Set())).toEqual([])
  })
  it('suggests good matches it can fill, one per company, and nothing already listed or applied to', () => {
    const list = candidates(feed, all, emptyTracker(), new Set(['oracle:c:1']), new Set())
    expect(suggestions(feed, all, emptyTracker(), list).map((c) => c.job.id)).toEqual(['lever:a:1', 'lever:d:1', 'ashby:b:1'])
    const t = track(['lever:a:1', 'Role', 'Acme', 'applied'])
    expect(suggestions(feed, all, t, []).map((c) => c.job.id)).toEqual(['lever:d:1', 'ashby:b:1'])
    expect(suggestions(feed, scored({ 'lever:a:2': 40 }), emptyTracker(), [])).toEqual([])
  })
  it('knows which jobs can be ticked on the Jobs page', () => {
    const t = track(['lever:a:1', 'R', 'Acme', 'applied'], ['lever:a:2', 'R', 'Acme', 'saved'])
    expect(jobs.filter((j) => canFill(j, t)).map((j) => j.id)).toEqual(['lever:a:2', 'ashby:b:1', 'lever:d:1'])
    expect(asCandidate(jobs[4], feed, all)).toMatchObject({ company: 'Delta', score: 80 })
  })
  it('leaves out jobs applied to, and pauses a company at interview stage', () => {
    const t = track(['LEVER:a:1', 'Role lever:a:1', 'Acme', 'applied'], ['x', 'Else', 'beta', 'interview'], ['y', 'Role lever:d:1', 'delta', 'rejected'])
    expect(pausedCompanies(t)).toEqual(['beta'])
    const list = candidates(feed, all, t, new Set(['ashby:b:1']), new Set(['a', 'b', 'd']))
    expect(list.map((c) => c.job.id)).not.toContain('lever:a:1')
    expect(list.find((c) => c.job.id === 'ashby:b:1')?.blocked).toMatch(/interview/)
    expect(list.find((c) => c.job.id === 'lever:d:1')?.blocked).toMatch(/already applied/)
    expect(firstTicks(list).size).toBe(0)
  })
})
