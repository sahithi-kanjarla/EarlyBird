import { useDataFile, type DataState } from './datafile'

export type NewsKind = 'release' | 'ai' | 'dev' | 'tech' | 'india'

export const KIND_LABEL: Record<NewsKind, string> = { release: 'AI release', ai: 'AI', dev: 'Developer tools', tech: 'Tech', india: 'India' }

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
  headline?: string // a plainer headline, when the pipeline has an AI set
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

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** "TechCrunch · 3h ago" or "Hacker News · 820 points · 3h ago". */
export function newsMeta(it: NewsItem, now: Date): string {
  const parts = [it.source]
  if (it.points) parts.push(`${it.points} points`)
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

/** Stories by the reader's own day, newest day first, keeping the pipeline's order inside it. */
export function byDay(items: NewsItem[], now: Date): NewsDay[] {
  const days = new Map<string, NewsDay & { time: number }>()
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  for (const it of items) {
    if (!it.published) continue
    const d = new Date(it.published)
    const key = dayKey(d)
    const label = key === dayKey(now) ? 'Today' : key === dayKey(yesterday) ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
    if (!days.has(key)) days.set(key, { key, label, items: [], time: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() })
    days.get(key)!.items.push(it)
  }
  return [...days.values()].sort((a, b) => b.time - a.time).map(({ time: _t, ...d }) => ({ ...d, items: d.items.sort((a, b) => b.score - a.score) }))
}

/** The biggest stories of the last 36 hours, for the Overview page. */
export function topNews(items: NewsItem[], now: Date, n: number): NewsItem[] {
  const recent = items.filter((i) => i.published && now.getTime() - new Date(i.published).getTime() < 36 * 3_600_000)
  return [...(recent.length ? recent : items)].sort((a, b) => b.score - a.score).slice(0, n)
}
