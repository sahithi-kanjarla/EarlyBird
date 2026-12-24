import { beforeEach, describe, expect, it } from 'vitest'
import { strongNew } from './notify'
import type { Scored } from './rank'
import {
  byStage,
  emptyTracker,
  exportTracker,
  followUpDraft,
  followUpsDue,
  daysSince,
  importTracker,
  markFollowedUp,
  move,
  remove,
  rememberApplyClick,
  syncSaved,
  takePendingApply,
  type JobSnapshot, progress, toggleStep } from './tracker'
import type { Job } from '../types'

const NOW = new Date('2026-12-22T10:00:00Z')
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000)
const snap = (id: string): JobSnapshot => ({ id, title: `Engineer ${id}`, company: 'Acme', apply_url: `https://acme.test/${id}` })
const snaps = new Map(['a', 'b', 'c'].map((id) => [id, snap(id)]))

describe('tracker', () => {
  it('puts saved jobs in Saved and drops them when un-saved, but keeps applications', () => {
    let t = syncSaved(emptyTracker(), new Set(['a', 'b']), snaps, NOW)
    expect(Object.keys(t.items).sort()).toEqual(['a', 'b'])
    expect(t.items.a.stage).toBe('saved')
    t = move(t, 'b', 'applied', NOW)
    t = syncSaved(t, new Set(), snaps, NOW)
    expect(Object.keys(t.items)).toEqual(['b']) // a was only saved; b is an application now
    expect(syncSaved(t, new Set(), snaps, NOW)).toBe(t) // no change, same object
  })

  it('removes a job without touching the others', () => {
    const t = syncSaved(emptyTracker(), new Set(['a', 'b']), snaps, NOW)
    expect(Object.keys(remove(t, 'a').items)).toEqual(['b'])
    expect(Object.keys(t.items)).toEqual(['a', 'b'])
  })

  it('keeps a copy of the job, so it stays after the job leaves the feed', () => {
    const t = syncSaved(emptyTracker(), new Set(['a']), snaps, NOW)
    expect(syncSaved(t, new Set(['a']), new Map(), NOW).items.a.title).toBe('Engineer a')
  })

  it('records the applied date once, and can track a job that was never saved', () => {
    let t = move(emptyTracker(), 'c', 'applied', NOW, snap('c'))
    expect(t.items.c.applied_at).toBe(NOW.toISOString())
    t = move(t, 'c', 'interview', days(3))
    expect(t.items.c.applied_at).toBe(NOW.toISOString())
    expect(byStage(t).interview.map((i) => i.id)).toEqual(['c'])
    expect(move(emptyTracker(), 'zzz', 'applied', NOW).items).toEqual({}) // unknown, no snapshot
  })

  it('asks for a follow-up after N quiet days, and again N days after the last one', () => {
    let t = move(emptyTracker(), 'a', 'applied', NOW, snap('a'))
    expect(followUpsDue(t, days(6))).toEqual([])
    expect(followUpsDue(t, days(7)).map((i) => i.id)).toEqual(['a'])
    t = markFollowedUp(t, 'a', days(7))
    expect(followUpsDue(t, days(10))).toEqual([])
    expect(followUpsDue(t, days(14)).length).toBe(1)
    expect(followUpsDue(move(t, 'a', 'interview', days(8)), days(30))).toEqual([]) // only Applied
    expect(followUpsDue({ ...t, followUpDays: 3 }, days(10)).length).toBe(1)
  })

  it('writes a follow-up with only the facts it has', () => {
    const t = move(emptyTracker(), 'a', 'applied', new Date('2026-12-01T10:00:00Z'), snap('a'))
    const text = followUpDraft(t.items.a, '')
    expect(text).toContain('Engineer a role at Acme on 1 December')
    expect(text).toContain('[name]')
    expect(text).toContain('[your name]')
    expect(followUpDraft(t.items.a, 'Asha')).toMatch(/Asha$/)
    expect(daysSince(NOW.toISOString(), new Date(NOW.getTime() - 5000))).toBe(0) // never "-1 days ago"
  })

  it('exports and imports, and refuses a broken file', () => {
    const t = move(emptyTracker(), 'a', 'applied', NOW, snap('a'))
    expect(importTracker(exportTracker(t))).toEqual({ ...t, inbox: [], seenMail: [], applications: [] })
    expect(() => importTracker('{"items": {"x": {"id": "x", "title": "T", "stage": "hired"}}}')).toThrow(/valid stage/)
    expect(() => importTracker('[]')).toThrow(/Not a JobScoop/)
  })
})

describe('Did you apply?', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    globalThis.sessionStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    } as Storage
  })

  it('asks once, and not in the same moment as the click', () => {
    rememberApplyClick(snap('a'), NOW)
    expect(takePendingApply(new Date(NOW.getTime() + 1000))).toBeNull() // focus from the click itself
    expect(takePendingApply(new Date(NOW.getTime() + 60_000))?.id).toBe('a')
    expect(takePendingApply(new Date(NOW.getTime() + 120_000))).toBeNull()
  })
})

describe('browser notifications', () => {
  const job = (id: string, seenHoursAgo: number): Job =>
    ({ id, title: id, company_id: 'acme', first_seen_at: new Date(NOW.getTime() - seenHoursAgo * 3_600_000).toISOString() }) as Job
  const scored = (score: number, ok = true) => ({ match: { ok, score, whyNot: null, reasons: [], gaps: [] } }) as unknown as Scored

  it('picks strong, fresh, not-yet-shown matches', () => {
    const jobs = [job('a', 1), job('b', 1), job('c', 1), job('d', 30), job('e', 1)]
    const s = new Map([
      ['a', scored(80)],
      ['b', scored(60)],
      ['c', scored(90, false)],
      ['d', scored(95)],
      ['e', scored(75)],
    ])
    expect(strongNew(jobs, s, NOW, 70, new Set(['e'])).map((j) => j.id)).toEqual(['a'])
  })
})

describe('next steps and progress', () => {
  const at = new Date('2026-12-22T10:00:00Z')
  const snap = (id: string) => ({ id, title: 'Dev', company: 'Acme', apply_url: 'https://x' })
  it('ticks a step for the current stage only', () => {
    let t = toggleStep(move(emptyTracker(), 'a', 'applied', at, snap('a')), 'a', 0)
    expect(t.items.a.done).toEqual(['applied:0'])
    t = toggleStep(move(t, 'a', 'interview', at), 'a', 0)
    expect(t.items.a.done).toEqual(['applied:0', 'interview:0'])
    expect(toggleStep(t, 'a', 0).items.a.done).toEqual(['applied:0'])
  })
  it('counts applications and answers', () => {
    let t = move(emptyTracker(), 'a', 'applied', new Date('2026-12-01T10:00:00Z'), snap('a'))
    t = move(t, 'b', 'applied', at, snap('b'))
    t = move(t, 'a', 'rejected', at)
    expect(progress(t, at)).toEqual({ sent: 2, week: 1, answered: 1 })
  })
})
