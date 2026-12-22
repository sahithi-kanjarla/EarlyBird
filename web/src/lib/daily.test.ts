import { describe, expect, it } from 'vitest'
import { emptyDaily, plan, skip, startupDraft, tick, type DailyItem, type DailyKind } from './daily'
import type { Startup } from './startups'

const item = (kind: DailyKind, n: number): DailyItem => ({ key: `${kind}:${n}`, kind, title: `${kind} ${n}`, sub: '' })
const some = (kind: DailyKind, n: number) => Array.from({ length: n }, (_, i) => item(kind, i))
const c = (follow = 0) => ({ followup: some('followup', follow), job: some('job', 5), startup: some('startup', 5), opportunity: some('opportunity', 5) })
const keys = (s: { picks: DailyItem[] }) => s.picks.map((p) => p.key)

describe('today for you', () => {
  it('picks two jobs, one startup and two opportunities', () => {
    expect(keys(plan(c(), emptyDaily(), 'd1'))).toEqual(['job:0', 'job:1', 'startup:0', 'opportunity:0', 'opportunity:1'])
  })
  it('puts a due follow-up first, with one opportunity', () => {
    expect(keys(plan(c(1), emptyDaily(), 'd1'))).toEqual(['followup:0', 'job:0', 'job:1', 'startup:0', 'opportunity:0'])
  })
  it('keeps a ticked item for the day and never brings it back', () => {
    const day1 = tick(plan(c(), emptyDaily(), 'd1'), 'job:0')
    expect(keys(plan(c(), day1, 'd1'))).toContain('job:0')
    const day2 = plan(c(), day1, 'd2')
    expect(keys(day2).slice(0, 2)).toEqual(['job:1', 'job:2'])
    expect(day2.done).toEqual([])
  })
  it('keeps a ticked follow-up on screen once it is no longer due', () => {
    const s = tick(plan(c(1), emptyDaily(), 'd1'), 'followup:0')
    expect(keys(plan(c(0), s, 'd1'))).toEqual(['followup:0', 'job:0', 'job:1', 'startup:0', 'opportunity:0'])
  })
  it('replaces a skipped item at once and for good', () => {
    const s = plan(c(), skip(plan(c(), emptyDaily(), 'd1'), 'startup:0'), 'd1')
    expect(keys(s)).toContain('startup:1')
    expect(keys(plan(c(), s, 'd2'))).not.toContain('startup:0')
  })
  it('undoes a tick made by mistake', () => {
    const s = tick(tick(plan(c(), emptyDaily(), 'd1'), 'job:0'), 'job:0')
    expect(keys(plan(c(), s, 'd2'))).toContain('job:0')
  })
  it('keeps the same picks all day when better ones appear', () => {
    const s = plan(c(), emptyDaily(), 'd1')
    const later = { ...c(), job: [item('job', 9), ...some('job', 5)] }
    expect(keys(plan(later, s, 'd1')).slice(0, 2)).toEqual(['job:0', 'job:1'])
  })
})

describe('message to a startup', () => {
  const s = { id: 'a.ai', name: 'Acme', one_liner: 'RAG for insurers.', tags: [], rounds: [], founders: [{ name: 'Asha Rao' }] } as unknown as Startup
  it('uses only known facts and brackets the rest', () => {
    const bank = { summaries: [{ fits: ['frontend'], text: 'I ship web apps.' }, { fits: ['RAG'], text: 'I build **RAG** search.' }] }
    const text = startupDraft(s, 'Sam', bank)
    expect(text).toContain('Hi Asha,')
    expect(text).toContain('I build RAG search.')
    expect(text).toContain('[your reason]')
    expect(text).not.toMatch(/raised|[—–]/)
    expect(startupDraft({ ...s, founders: [] }, '', null)).toMatch(/Hi \[name\][\s\S]*\[your name\]/)
  })
})
