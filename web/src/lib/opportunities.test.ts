import { describe, expect, it } from 'vitest'
import newsSample from '../../sample-data/news.json'
import sample from '../../sample-data/opportunities.json'
import { newsMeta, hostOf, type NewsFile } from './news'
import { canEnter, isNew, closingSoon, daysLeft, farAway, fitReasons, nextDate, rankOpportunities, statusAt, type OpportunitiesFile, type Opportunity } from './opportunities'
import { EMPTY_PROFILE, type Profile } from './profile'

const file = sample as OpportunitiesFile
const byId = (id: string) => file.items.find((o) => o.id === id) as Opportunity
const mentorship = byId('sample-mentorship') // proposals 2027-03-15 to 2027-03-30
const profile = (p: Partial<Profile>): Profile => ({ ...EMPTY_PROFILE, ...p })
const india = profile({ locations: { preferred: ['Hyderabad'], open_to_relocate: false, relocate_if_pay_at_least: '' }, skills: ['Python', 'React'], types_wanted: ['internship'] })

describe('opportunity dates', () => {
  it('works out status from the dates as of now', () => {
    expect(statusAt(mentorship, new Date('2027-01-01'))).toBe('upcoming')
    expect(statusAt(mentorship, new Date('2027-03-20'))).toBe('open')
    expect(statusAt(mentorship, new Date('2027-04-01'))).toBe('closed')
  })

  it('flags deadlines within 14 days only while not closed', () => {
    expect(closingSoon(mentorship, new Date('2027-03-20'))).toBe(true)
    expect(daysLeft(mentorship, new Date('2027-03-20T18:00:00Z'))).toBe(10)
    expect(closingSoon(mentorship, new Date('2027-03-01'))).toBe(false)
    expect(closingSoon(mentorship, new Date('2027-04-01'))).toBe(false)
  })

  it('shows the opening date before it opens and the deadline after', () => {
    expect(nextDate(mentorship, new Date('2027-01-01'))?.label).toBe('Opens')
    expect(nextDate(mentorship, new Date('2027-03-20'))?.label).toBe('Proposals due')
    expect(nextDate(byId('sample-fellowship'), new Date('2027-01-01'))).toBeNull()
  })
})

describe('opportunity fit', () => {
  it('gives plain reasons from the profile', () => {
    expect(fitReasons(byId('gh:example/project#1'), india)).toContain('Python')
    expect(fitReasons(byId('mlh:https://hack-one.example/'), india)).toContain('In India')
    expect(fitReasons(byId('mlh:https://online-hack.example/'), india)).toContain('Online')
    expect(fitReasons(mentorship, india)).toContain('Paid')
    expect(fitReasons(mentorship, null)).toEqual([])
  })

  it('treats in-person hackathons abroad as far away for an India profile only', () => {
    const abroad: Opportunity = { ...byId('mlh:https://hack-one.example/'), location: 'Toronto, CA' }
    expect(farAway(abroad, india)).toBe(true)
    expect(farAway(abroad, null)).toBe(false)
    expect(farAway(byId('mlh:https://online-hack.example/'), india)).toBe(false)
  })

  it('puts closing-soon first and closed last', () => {
    const now = new Date('2027-03-20')
    const ranked = rankOpportunities(file.items, india, now)
    expect(ranked[0].id).toBe('sample-mentorship')
    expect(statusAt(ranked.at(-1) as Opportunity, now)).toBe('closed')
  })
})

describe('who can enter, and what is new', () => {
  const o = (p: Partial<Opportunity>): Opportunity => ({ id: 'x', name: 'X', url: 'https://x', kind: 'research', tags: [], status: 'open', ...p })
  it('hides what a 2026 graduate in India cannot enter, and keeps what is not stated', () => {
    expect(canEnter(o({}), india)).toBe(true)
    expect(canEnter(o({ grad_ok: false }), india)).toBe(false)
    expect(canEnter(o({ india_ok: false }), null)).toBe(false)
  })
  it('shows beginner issues for my skills, and projects built in India', () => {
    const issue = (tag: string) => o({ kind: 'issue', tags: ['open_source', tag] })
    expect(canEnter(issue('python'), india)).toBe(true)
    expect(canEnter(issue('docker'), india)).toBe(false)
    expect(canEnter(issue('india'), india)).toBe(true)
  })
  it('puts new items before older open ones, and lists to browse last', () => {
    const now = new Date('2026-12-22T10:00:00Z')
    const fresh = o({ id: 'new', first_seen_at: '2026-12-21T10:00:00Z' })
    expect(isNew(fresh, now)).toBe(true)
    expect(isNew(o({ first_seen_at: '2026-12-01T10:00:00Z' }), now)).toBe(false)
    expect(rankOpportunities([o({ id: 'list', tags: ['browse'] }), o({ id: 'old' }), fresh], india, now).map((x) => x.id)).toEqual(['new', 'old', 'list'])
  })
  it('names the city when it is one of mine', () => {
    expect(fitReasons(o({ location: 'Hyderabad, India' }), india)).toContain('In Hyderabad')
  })
})

describe('news', () => {
  it('formats the meta line with points for Hacker News', () => {
    const items = (newsSample as NewsFile).items
    expect(newsMeta(items[0], new Date('2026-12-22T06:00:00Z'))).toBe('Hacker News · 640 points · 3h ago')
    expect(newsMeta(items[1], new Date('2026-12-24T06:00:00Z'))).toBe('Example Daily · 2d ago')
    expect(hostOf('https://www.example.com/a')).toBe('example.com')
    expect(hostOf('not a url')).toBe('')
  })
})
