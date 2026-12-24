import { useDataFile, type DataState } from './datafile'
import { interests, roleFor } from './interests'
import { namesPlace } from './places'
import type { Profile } from './profile'
import { hasPhrase } from './rules'
import { nameKey } from './startups'
import type { Feed } from '../types'

export type NewsKind = 'hiring' | 'layoffs' | 'office' | 'funding' | 'launch' | 'skills'

export const KIND_LABEL: Record<NewsKind, string> = { hiring: 'Hiring', layoffs: 'Job cuts', office: 'New office', funding: 'Funding', launch: 'Launch', skills: 'Skills' }

export interface NewsItem {
  id: string
  title: string
  url: string
  source: string
  published?: string
  summary?: string
  summary_by?: string
  points?: number
  comments?: number
  discussion?: string
  kind?: NewsKind
  also?: { source: string; url: string }[]
  headline?: string // a plainer headline, when it differs from the publisher's
  why?: string // why it matters when looking for a job
  company?: string
  score: number
}

export interface NewsFile {
  generated_at: string
  count: number
  fetched: Record<string, number>
  problems: string[]
  items: NewsItem[]
}

export type NewsState = DataState<NewsFile>

const SAMPLE_URL = new URL('../../sample-data/news.json', import.meta.url).href
export const useNews = () => useDataFile<NewsFile>('news.json', SAMPLE_URL)

/** "TechCrunch · 3h ago". */
export function newsMeta(it: NewsItem, now: Date): string {
  const parts = [it.source]
  if (it.published) {
    const h = Math.max(0, Math.round((now.getTime() - new Date(it.published).getTime()) / 3_600_000))
    parts.push(h < 1 ? 'just now' : h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`)
  }
  return parts.join(' · ')
}

export interface NewsDay {
  key: string
  label: string
  items: NewsItem[]
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

/** Points for a story that fits: 15 is about one step of usefulness. */
const FIT = { role: 15, startups: 8, city: 10, skill: 8 }
const textOf = (it: NewsItem) => [it.title, it.headline, it.summary].join(' ')

/** What a story has to do with the reader: a role of theirs, a city, a skill. */
export function newsFit(it: NewsItem, profile: Profile | null): { field: string | null; city: string | null; skill: string | null; points: number } {
  const text = textOf(it)
  const list = interests(profile)
  // Every raise is startup news, so that alone says less than the reader's own field.
  const field = roleFor(text, list.map((i) => ({ ...i, topics: i.topics.filter((t) => t !== 'startups') })))
  const startup = !field && !!roleFor(text, list)
  const city = profile?.locations.preferred.find((c) => !/^(remote|india)$/i.test(c.trim()) && namesPlace(`${text} ${it.why ?? ''}`, c)) ?? null
  const skill = profile?.skills.find((s) => s.length > 1 && hasPhrase(text, s)) ?? null
  return { field, city, skill, points: (field ? FIT.role : startup ? FIT.startups : 0) + (city ? FIT.city : 0) + (skill ? FIT.skill : 0) }
}

/** "AI Engineer, Bengaluru", or null when nothing fits. */
export function fitText(it: NewsItem, profile: Profile | null): string | null {
  const { field, city, skill } = newsFit(it, profile)
  return [field, skill, city].filter((x, i, all) => x && all.indexOf(x) === i).join(', ') || null
}

function ranked(items: NewsItem[], profile: Profile | null): NewsItem[] {
  const points = new Map(items.map((i) => [i, i.score + newsFit(i, profile).points]))
  return [...items].sort((a, b) => points.get(b)! - points.get(a)!)
}

/** The jobs in the feed at the company a story is about: the shortest way from news to applying. */
export function jobsAt(it: NewsItem, feed: Feed): { name: string; count: number } | null {
  const key = nameKey(it.company ?? '')
  if (key.length < 3) return null
  const id = Object.keys(feed.companies).find((k) => nameKey(feed.companies[k].name) === key)
  const count = id ? feed.jobs.filter((j) => j.company_id === id).length : 0
  return id && count ? { name: feed.companies[id].name, count } : null
}

/** Stories by the reader's own day. Today always comes first, even when it is empty; then the
 *  other days, newest first. Inside a day, the most useful to the reader first. */
export function byDay(items: NewsItem[], now: Date, profile: Profile | null = null): NewsDay[] {
  const today = dayKey(now)
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))
  const days = new Map<string, NewsDay & { time: number }>([[today, { key: today, label: 'Today', items: [], time: Infinity }]])
  for (const it of items) {
    if (!it.published) continue
    const d = new Date(it.published)
    const key = d > now ? today : dayKey(d)
    const label = key === yesterday ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
    if (!days.has(key)) days.set(key, { key, label, items: [], time: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() })
    days.get(key)!.items.push(it)
  }
  return [...days.values()].sort((a, b) => b.time - a.time).map((d) => ({ key: d.key, label: d.label, items: ranked(d.items, profile) }))
}

/** The most useful stories of the last 36 hours, for the Overview page. */
export function topNews(items: NewsItem[], now: Date, n: number, profile: Profile | null = null): NewsItem[] {
  const recent = items.filter((i) => i.published && now.getTime() - new Date(i.published).getTime() < 36 * 3_600_000)
  return ranked(recent.length ? recent : items, profile).slice(0, n)
}
