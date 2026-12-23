// Hiring posts found by the pipeline (pipeline/posts -> data/posts.json). They are posts
// people wrote, not verified jobs, and are shown only on the Hiring posts page.
import { useDataFile, type DataState } from './datafile'
import { roleKeys } from './match'
import type { Profile } from './profile'

export type PostSite = 'hn' | 'reddit' | 'linkedin' | 'x'

export interface LivePost {
  id: string
  site: PostSite
  url: string
  role: string
  more_roles?: number
  company?: string
  place?: string
  remote?: boolean
  remote_open?: boolean
  by?: 'hirer' | 'shared' // by the person hiring, or passed on by someone else
  level?: 'fresher' | 'senior' // absent: neither is said
  keys?: string[]
  skills?: string[]
  posted_at: string
}

export interface PostsFile {
  generated_at: string
  count: number
  sources: Record<string, string>
  posts: LivePost[]
}

export type LivePostsState = DataState<PostsFile>

export const SITE_NAME: Record<PostSite, string> = { linkedin: 'LinkedIn', x: 'X', reddit: 'Reddit', hn: 'Hacker News' }

/** No sample posts: made-up people hiring would mislead. A missing file reads as "none yet". */
const NONE: PostsFile = { generated_at: '', count: 0, sources: {}, posts: [] }
export const useLivePosts = () => useDataFile<PostsFile>('posts.json', null, NONE)

export interface PostFilter {
  mine: boolean // only my roles, and nothing marked senior
  site: PostSite | 'all'
  shared?: boolean // also posts passed on by people who are not hiring
  query: string
}

/** Role keys the profile asks for; "software" also covers its specialised kinds. */
function wantedKeys(p: Profile | null): Set<string> | null {
  if (!p) return null
  const keys = [...p.roles.primary, ...p.roles.also_fine, ...p.roles.only_if_fresher_friendly].flatMap((r) => roleKeys(r))
  return keys.length ? new Set(keys) : null
}

export function filterPosts(posts: LivePost[], f: PostFilter, profile: Profile | null): LivePost[] {
  const wanted = wantedKeys(profile)
  const words = f.query.toLowerCase().split(/\s+/).filter(Boolean)
  return posts.filter((p) => {
    if (!f.shared && p.by === 'shared') return false
    if (f.site !== 'all' && p.site !== f.site) return false
    if (f.mine && p.level === 'senior') return false
    if (f.mine && wanted && p.keys?.length && !p.keys.some((k) => wanted.has(k))) return false
    const text = [p.role, p.company, p.place, p.remote ? 'remote' : '', SITE_NAME[p.site], ...(p.skills ?? [])].join(' ').toLowerCase()
    return words.every((w) => text.includes(w))
  })
}

/** Sources that have posts, in a fixed order, for the filter. */
export function sitesIn(posts: LivePost[]): PostSite[] {
  return (['linkedin', 'x', 'reddit', 'hn'] as const).filter((s) => posts.some((p) => p.site === s))
}

/** "posted 20 min ago", "posted 5h ago", "posted 3 days ago", "posted 4 Dec". */
export function postedLabel(iso: string, now: Date): string {
  const d = new Date(iso)
  const minutes = Math.max(1, Math.floor((now.getTime() - d.getTime()) / 60_000))
  if (minutes < 60) return `posted ${minutes} min ago`
  if (minutes < 48 * 60) return `posted ${Math.floor(minutes / 60)}h ago`
  if (minutes < 7 * 1440) return `posted ${Math.floor(minutes / 1440)} days ago`
  return `posted ${d.getDate()} ${d.toLocaleString('en', { month: 'short' })}`
}
