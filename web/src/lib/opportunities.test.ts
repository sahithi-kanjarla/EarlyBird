import { normalizeProfile } from './profile'
import { describe, expect, it } from 'vitest'
import newsSample from '../../sample-data/news.json'
import sample from '../../sample-data/opportunities.json'
import { newsMeta, type NewsFile } from './news'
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

describe('active first, closed last', () => {
  const now = new Date('2026-12-24T10:00:00Z')
  const o = (p: Partial<Opportunity>): Opportunity => ({ id: 'x', name: 'X', url: 'https://x', kind: 'program', tags: [], status: 'unknown', ...p })
  it('never calls an unconfirmed or long unchecked one open', () => {
    expect(statusAt(o({}), now)).toBe('unknown')
    expect(statusAt(o({ status: 'open', always: true, checked_at: '2026-12-24T02:00:00Z' }), now)).toBe('open')
    expect(statusAt(o({ status: 'open', always: true, checked_at: '2026-12-10T02:00:00Z' }), now)).toBe('unknown')
    expect(statusAt(o({ status: 'open', deadline: '2026-12-23T00:00:00Z' }), now)).toBe('closed')
    expect(statusAt(o({ status: 'upcoming', starts_at: '2026-12-24T00:00:00Z', ends_at: '2026-12-25T00:00:00Z' }), now)).toBe('open')
  })
  it('orders open, coming up, not confirmed, closed', () => {
    const list = [o({ id: 'closed', status: 'closed' }), o({ id: 'maybe', first_seen_at: '2026-12-24T00:00:00Z' }), o({ id: 'later', opens_at: '2027-01-10T00:00:00Z', status: 'upcoming' }), o({ id: 'open', status: 'open', deadline: '2027-06-01T00:00:00Z' })]
    expect(rankOpportunities(list, india, now).map((x) => x.id)).toEqual(['open', 'later', 'maybe', 'closed'])
  })
  it("follows the roles in the profile, Founder's Office included", () => {
    const due = { status: 'open' as const, deadline: '2027-06-01T00:00:00Z' }
    const list = [o({ id: 'hack', kind: 'hackathon', ...due }), o({ id: 'startup', kind: 'startup', ...due })]
    const top = (role: string) => rankOpportunities(list, profile({ roles: { primary: [role], also_fine: [], only_if_fresher_friendly: [] } }), now)[0].id
    expect(top("Founder's Office")).toBe('startup')
    expect(top('Backend Engineer')).toBe('hack')
  })
  it('shows student-only programs to students', () => {
    const only = o({ grad_ok: false })
    expect(canEnter(only, profile({ grad_year: 2028 }), now)).toBe(true)
    expect(canEnter(only, profile({ grad_year: 2026 }), now)).toBe(false)
  })
})

describe('news', () => {
  it('says where a story is from and how old it is', () => {
    const items = (newsSample as NewsFile).items
    expect(newsMeta(items[0], new Date('2026-12-22T06:00:00Z'))).toBe('Example Daily · 3h ago')
    expect(newsMeta(items[1], new Date('2026-12-24T06:00:00Z'))).toBe('Example Startups · 2d ago')
  })
})

describe('people whose roles are not software', () => {
  const contest = { id: 'c', name: 'Predict Equity Returns', url: 'x', kind: 'competition', what: 'AI and data competition: finance.', tags: ['ai', 'data', 'online'], status: 'open', deadline: '2026-12-25T00:00:00Z', source: 'x' } as Opportunity
  const course = { id: 'k', name: 'Free course on accounting', url: 'x', kind: 'course', tags: ['online'], status: 'open', always: true, checked_at: '2026-12-22T00:00:00Z' } as Opportunity
  const when = new Date('2026-12-22T06:00:00Z')
  const first = (role: string) => rankOpportunities([contest, course], normalizeProfile({ roles: { primary: [role] } }).profile, when)[0].id
  it('puts a coding contest first only for those who code', () => {
    expect(first('AI Engineer')).toBe('c')
    expect(first('Accountant')).toBe('k')
    expect(first('HR Associate')).toBe('k')
    expect(fitReasons(contest, normalizeProfile({ roles: { primary: ['Accountant'] } }).profile)).not.toContain('Accountant')
  })
})
