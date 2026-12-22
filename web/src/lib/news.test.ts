import { describe, expect, it } from 'vitest'
import { byDay, topNews, type NewsItem } from './news'

const now = new Date(2026, 11, 22, 9)
const at = (d: Date, score: number): NewsItem => ({ id: String(score), title: `s${score}`, url: 'https://x', source: 'X', published: d.toISOString(), score })
const items = [at(new Date(2026, 11, 22, 1), 10), at(new Date(2026, 11, 22, 8), 40), at(new Date(2026, 11, 21, 23), 90), at(new Date(2026, 11, 18, 9), 99)]

describe('news', () => {
  it('groups by day, newest day first, biggest story first', () => {
    const days = byDay(items, now)
    expect(days.map((d) => d.label)).toEqual(['Today', 'Yesterday', 'Friday 18 December'])
    expect(days[0].items.map((i) => i.score)).toEqual([40, 10])
  })
  it('puts the biggest recent stories on the Overview', () => {
    expect(topNews(items, now, 2).map((i) => i.score)).toEqual([90, 40])
  })
})
