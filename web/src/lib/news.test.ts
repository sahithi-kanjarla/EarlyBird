import { describe, expect, it } from 'vitest'
import { byDay, fitText, jobsAt, newsFit, topNews, type NewsItem } from './news'
import { normalizeProfile } from './profile'
import type { Feed } from '../types'

const now = new Date(2026, 11, 22, 9)
const at = (d: Date, score: number, title = `s${score}`): NewsItem => ({ id: String(score), title, url: 'https://x', source: 'X', published: d.toISOString(), score })
const items = [at(new Date(2026, 11, 22, 1), 10), at(new Date(2026, 11, 22, 8), 40), at(new Date(2026, 11, 21, 23, 59), 90), at(new Date(2026, 11, 18, 9), 99)]

describe('news', () => {
  it("puts today first by the reader's own clock, then older days", () => {
    const days = byDay(items, now)
    expect(days.map((d) => d.label)).toEqual(['Today', 'Yesterday', 'Friday 18 December'])
    expect(days[0].items.map((i) => i.score)).toEqual([40, 10]) // 1 am today counts, 11:59 pm does not
  })
  it('keeps an empty Today when nothing is new, so the page can say so', () => {
    const days = byDay(items.slice(2), now)
    expect(days[0]).toMatchObject({ label: 'Today', items: [] })
    expect(byDay([], now)).toHaveLength(1)
  })
  it('puts the most useful recent stories on the Overview', () => {
    expect(topNews(items, now, 2).map((i) => i.score)).toEqual([90, 40])
  })
  it("moves stories for the reader's roles up, Founder's Office included", () => {
    const { profile } = normalizeProfile({ roles: { primary: ["Founder's Office"] } })
    const today = [at(new Date(2026, 11, 22, 8), 40, 'Highlights from Git 2.98'), at(new Date(2026, 11, 22, 7), 35, 'Fooly raises ₹25 crore')]
    expect(newsFit(today[1], profile).points).toBeGreaterThan(5)
    expect(byDay(today, now, profile)[0].items[0].title).toBe('Fooly raises ₹25 crore')
    // "Engineering" alone is not software: a metal company's raise is not news for a developer.
    const metal = at(now, 1, 'Lasercut, a precision engineering company, raises ₹20 crore')
    expect(fitText(metal, normalizeProfile({ roles: { primary: ['Software Engineer'] } }).profile)).toBeNull()
    expect(byDay(today, now, null)[0].items[0].title).toBe('Highlights from Git 2.98')
  })
  it('follows the role, the city and the skills of people outside software too', () => {
    const p = (d: object) => normalizeProfile(d).profile
    const a = at(now, 35, 'AI recruiting startup Kello raises $3 million')
    const b = at(now, 35, 'Precision engineering and manufacturing company Lasercut raises ₹20 crore')
    const c = { ...at(now, 35, 'Solar startup Metafin raises ₹15 crore'), why: 'Based in Pune.' }
    const first = (d: object) => byDay([a, b, c], now, p(d))[0].items[0].title
    expect(first({ roles: { primary: ['HR Associate'] } })).toBe(a.title)
    expect(first({ roles: { primary: ['Mechanical Engineer'] } })).toBe(b.title)
    expect(first({ locations: { preferred: ['Pune'] } })).toBe(c.title)
    expect(fitText(c, p({ locations: { preferred: ['Pune'] } }))).toBe('Pune')
  })
  it('links a story to the jobs of its company, by name', () => {
    const feed = { companies: { 'kello.ai': { name: 'Kello Technologies Pvt Ltd' } }, jobs: [{ company_id: 'kello.ai' }, { company_id: 'kello.ai' }] } as unknown as Feed
    expect(jobsAt({ ...at(now, 1), company: 'Kello' }, feed)).toEqual({ name: 'Kello Technologies Pvt Ltd', count: 2 })
    expect(jobsAt({ ...at(now, 1), company: 'Other' }, feed)).toBeNull()
  })
})
