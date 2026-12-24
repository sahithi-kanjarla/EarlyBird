import { describe, expect, it } from 'vitest'
import { filterPosts, postedLabel, sitesIn, type LivePost } from './livePosts'
import { normalizeProfile } from './profile'

const post = (p: Partial<LivePost>): LivePost => ({ id: p.role ?? 'x', site: 'hn', url: 'https://x', role: 'Software Engineer', posted_at: '2026-12-20T10:00:00Z', ...p })
const all = [
  post({ role: 'Backend Engineer', keys: ['backend', 'software'], company: 'Kitepay', place: 'Pune' }),
  post({ role: 'Security Engineer', keys: ['security'], site: 'linkedin' }),
  post({ role: 'Staff Engineer', keys: ['backend'], level: 'senior' }),
]
const f = { mine: true, site: 'all' as const, query: '' }

describe('live posts', () => {
  it('shows my roles and hides senior ones', () => {
    const { profile } = normalizeProfile({ roles: { primary: ['Backend Engineer'] } })
    expect(filterPosts(all, f, profile).map((p) => p.role)).toEqual(['Backend Engineer'])
    expect(filterPosts(all, f, null)).toHaveLength(2)
    expect(filterPosts(all, { ...f, mine: false }, profile)).toHaveLength(3)
  })
  it("follows roles outside engineering, Founder's Office and made-up ones included", () => {
    const posts = [...all, post({ role: "Founder's Office Associate", keys: ['founders_office'] }), post({ role: 'Community Lead', keys: ['gtm'] })]
    const mine = (role: string) => filterPosts(posts, f, normalizeProfile({ roles: { primary: [role] } }).profile).map((p) => p.role)
    expect(mine("Founder's Office")).toEqual(["Founder's Office Associate"])
    expect(mine('Community Lead')).toEqual(['Community Lead'])
  })
  it('searches role, company and place, and filters by source', () => {
    expect(filterPosts(all, { ...f, query: 'kitepay pune' }, null)).toHaveLength(1)
    expect(filterPosts(all, { ...f, site: 'linkedin' }, null).map((p) => p.role)).toEqual(['Security Engineer'])
    expect(sitesIn(all)).toEqual(['linkedin', 'hn'])
  })
  it('hides posts passed on by others until asked', () => {
    const both = [post({ role: 'Founding Engineer', by: 'hirer' }), post({ role: 'SDE', by: 'shared' })]
    expect(filterPosts(both, f, null).map((p) => p.role)).toEqual(['Founding Engineer'])
    expect(filterPosts(both, { ...f, shared: true }, null)).toHaveLength(2)
  })
  it('says when it was posted', () => {
    const now = new Date(2026, 11, 22, 1)
    expect(postedLabel(new Date(2026, 11, 22, 0, 40).toISOString(), now)).toBe('posted 20 min ago')
    expect(postedLabel(new Date(2026, 11, 22, 0).toISOString(), now)).toBe('posted 1h ago')
    // The same post, opened an hour later.
    expect(postedLabel(new Date(2026, 11, 22, 0).toISOString(), new Date(2026, 11, 22, 2))).toBe('posted 2h ago')
    expect(postedLabel(new Date(2026, 11, 19, 0).toISOString(), now)).toBe('posted 3 days ago')
    expect(postedLabel(new Date(2026, 11, 4).toISOString(), now)).toBe('posted 4 Dec')
  })
})
