import { describe, expect, it } from 'vitest'
import { byDay, newsFit, topNews, type NewsItem } from './news'
import { normalizeProfile } from './profile'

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
    expect(newsFit(today[1], profile)).toBe("Founder's Office")
    expect(byDay(today, now, profile)[0].items[0].title).toBe('Fooly raises ₹25 crore')
    // "Engineering" alone is not software: a metal company's raise is not news for a developer.
    const metal = at(now, 1, 'Lasercut, a precision engineering company, raises ₹20 crore')
    expect(newsFit(metal, normalizeProfile({ roles: { primary: ['Software Engineer'] } }).profile)).toBeNull()
    expect(byDay(today, now, null)[0].items[0].title).toBe('Highlights from Git 2.98')
  })
})
