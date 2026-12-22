import { describe, expect, it } from 'vitest'
import { acceptPending, advance, applyEvents, candidates, checkLink, ignorePending, normCompany } from './inbox'
import { emptyTracker, move, type MailEvent, type TrackerData } from './tracker'

const NOW = new Date('2026-12-10T10:00:00Z')
const ev = (id: string, stage: MailEvent['stage'], company: string, extra: Partial<MailEvent> = {}): MailEvent => ({
  id,
  stage,
  company,
  role: '',
  at: `2026-12-${String(10 + Number(id.replace(/\D/g, '') || 0)).padStart(2, '0')}T10:00:00Z`,
  link: `https://mail.google.com/mail/u/0/#all/${id}`,
  subject: `${stage} at ${company}`,
  confidence: 'high',
  ...extra,
})
const track = (t: TrackerData, id: string, company: string, title = 'Backend Engineer') =>
  move(t, id, 'applied', NOW, { id, title, company, apply_url: `https://x.test/${id}` })

describe('Gmail events in the tracker', () => {
  it('matches company names loosely', () => {
    expect(normCompany('Acme Technologies Pvt. Ltd.')).toBe('acme')
    const t = track(emptyTracker(), 'a', 'Acme Technologies')
    expect(candidates(t, ev('1', 'interview', 'Acme')).map((i) => i.id)).toEqual(['a'])
    expect(candidates(t, ev('1', 'interview', 'Acmeco'))).toEqual([])
  })

  it('moves a card forward, never back, and keeps the email in its history', () => {
    let t = track(emptyTracker(), 'a', 'Acme')
    const r = applyEvents(t, [ev('1', 'interview', 'Acme'), ev('2', 'screening', 'Acme')])
    t = r.data
    expect(t.items.a.stage).toBe('interview') // the later screening email doesn't move it back
    expect(t.items.a.history?.map((h) => h.stage)).toEqual(['interview', 'screening'])
    expect(r.changes).toHaveLength(1)
    expect(r.changes[0]).toMatchObject({ itemId: 'a', from: 'applied', to: 'interview' })
  })

  it('a rejection ends a card, but never overrides an offer', () => {
    const t = track(emptyTracker(), 'a', 'Acme')
    expect(applyEvents(t, [ev('1', 'rejected', 'Acme')]).data.items.a.stage).toBe('rejected')
    const offered = applyEvents(t, [ev('1', 'offer', 'Acme')]).data
    expect(applyEvents(offered, [ev('2', 'rejected', 'Acme')]).data.items.a.stage).toBe('offer')
  })

  it('an assessment shows as Screening, with the assessment in its history', () => {
    const it = advance(track(emptyTracker(), 'a', 'Acme').items.a, ev('1', 'assessment', 'Acme'))
    expect(it.stage).toBe('screening')
    expect(it.history?.[0].stage).toBe('assessment')
  })

  it('a clear "application received" from a new company becomes an Applied card', () => {
    const r = applyEvents(emptyTracker(), [ev('1', 'applied', 'Globex', { role: 'Data Analyst' })])
    const it = r.data.items['mail:1']
    expect(it).toMatchObject({ title: 'Data Analyst', company: 'Globex', stage: 'applied', apply_url: 'https://mail.google.com/mail/u/0/#all/1' })
    expect(applyEvents(emptyTracker(), [ev('1', 'applied', 'Globex')]).data.items['mail:1'].title).toBe('[role not in the email]')
  })

  it('anything uncertain waits for you', () => {
    let t = track(track(emptyTracker(), 'a', 'Acme'), 'b', 'Acme', 'Frontend Engineer')
    const r = applyEvents(t, [
      ev('1', 'interview', 'Acme'), // two Acme cards, no role
      ev('2', 'interview', 'Globex'), // not tracked
      ev('3', 'rejected', 'Initech', { confidence: 'low' }), // unclear sender
      ev('4', 'interview', 'Acme', { role: 'Frontend Engineer' }), // role picks card b
    ])
    t = r.data
    expect(t.inbox?.map((p) => [p.event.id, p.why])).toEqual([
      ['1', 'several'],
      ['2', 'not tracked'],
      ['3', 'unclear'],
    ])
    expect(t.items.b.stage).toBe('interview')
    expect(t.items.a.stage).toBe('applied')
    // your answers
    t = acceptPending(t, '1', 'a')
    expect(t.items.a.stage).toBe('interview')
    t = acceptPending(t, '2', null)
    expect(t.items['mail:2']).toMatchObject({ company: 'Globex', stage: 'interview' })
    t = ignorePending(t, '3')
    expect(t.inbox).toEqual([])
  })

  it('handles each email once', () => {
    const t = track(emptyTracker(), 'a', 'Acme')
    const once = applyEvents(t, [ev('1', 'interview', 'Acme')]).data
    const twice = applyEvents(once, [ev('1', 'interview', 'Acme')])
    expect(twice.changes).toEqual([])
    expect(twice.data.items.a.history).toHaveLength(1)
  })

  it('checks the pasted link', () => {
    expect(checkLink('https://script.google.com/macros/s/AKfycbx-abc_123/exec?token=0123456789abcdef0123')).toBeNull()
    expect(checkLink('https://evil.example/exec?token=0123456789abcdef')).toMatch(/showLink/)
    expect(checkLink('https://script.google.com/macros/s/AKfycbx/exec')).toMatch(/showLink/)
  })
})
