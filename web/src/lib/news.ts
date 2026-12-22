import { useDataFile, type DataState } from './datafile'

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
  topics?: string[]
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
