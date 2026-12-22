import { ArrowUpRight, Bookmark, Check, ClipboardPaste, Search, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { PageHeader } from '../components/Page'
import { Card, CardHeader } from '../components/ui'
import { FEED_URL } from '../lib/config'
import { boardUrl, loadCompanyIndex, lookupCompany, parsePost, searchLinks, usePosts, type IndexRow, type SavedPost } from '../lib/posts'
import type { PageProps } from './types'

const SITE_LABEL = { linkedin: 'LinkedIn', x: 'X', other: 'a link' }
const field = 'h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none'

function SearchCard({ profile }: Pick<PageProps, 'profile'>) {
  const links = searchLinks(profile)
  return (
    <Card>
      <CardHeader title="Search hiring posts" sub="Built from your roles and places, newest first. They open in your own browser, where you are logged in. JobScoop never visits LinkedIn or X." />
      <ul className="grid gap-2 px-5 pb-5 sm:grid-cols-2">
        {links.map((l) => (
          <li key={l.url}>
            <a href={l.url} target="_blank" rel="noreferrer" className="flex h-11 items-center gap-2.5 rounded-lg border border-line px-3 text-sm text-ink-2 hover:border-ink hover:text-ink">
              <span className="grid size-6 shrink-0 place-items-center rounded bg-subtle text-[11px] font-bold text-ink">{l.site === 'linkedin' ? 'in' : 'X'}</span>
              <span className="flex-1 truncate">{l.label}</span>
              <ArrowUpRight className="size-4 shrink-0 text-faint" aria-hidden />
            </a>
          </li>
        ))}
      </ul>
      {!profile && <p className="border-t border-line px-5 py-3 text-[13px] text-muted">Add roles and places on the Profile page for searches made for you.</p>}
    </Card>
  )
}

function PasteCard({ feed, saved, onSaved }: Pick<PageProps, 'feed' | 'saved'> & { onSaved: (p: SavedPost) => void }) {
  const [text, setText] = useState('')
  const [index, setIndex] = useState<IndexRow[]>([])
  const [company, setCompany] = useState('')
  const [role, setRole] = useState('')
  const [done, setDone] = useState(false)
  const parsed = useMemo(() => (text.trim() ? parsePost(text) : null), [text])

  useEffect(() => {
    loadCompanyIndex(FEED_URL).then(setIndex)
  }, [])
  // A fresh paste fills the editable guesses.
  const onText = (value: string) => {
    setText(value)
    const p = value.trim() ? parsePost(value) : null
    setCompany(p?.companies[0] ?? '')
    setRole(p?.role ?? '')
    setDone(false)
  }

  const post = parsed ? { ...parsed, companies: company ? [company, ...parsed.companies] : parsed.companies, role: role || null } : null
  const found = post ? lookupCompany(post, index, feed) : null
  const row = found?.companyId ? index.find((r) => r[0] === found.companyId) : undefined
  const careers = row ? boardUrl(row[2], row[3]) : null

  const save = () => {
    if (!post || !found) return
    const jobIds = found.jobs.map((j) => j.id)
    for (const id of jobIds) if (!saved.items.has(id)) saved.toggle(id)
    onSaved({
      id: post.url ?? `${Date.now()}`,
      savedAt: new Date().toISOString(),
      source: post.source,
      url: post.url,
      text: text.trim().slice(0, 2000),
      company: found.name ?? (company || null),
      companyId: found.companyId,
      role: role || null,
      jobIds,
    })
    setDone(true)
  }

  return (
    <Card>
      <CardHeader title="Paste a post" sub="Copy a hiring post (or its link) from LinkedIn or X. JobScoop reads the text here, finds the company in its list and checks its careers-page jobs." />
      <div className="space-y-4 px-5 pb-5">
        <label className="block">
          <span className="sr-only">Post text or link</span>
          <textarea
            value={text}
            onChange={(e) => onText(e.target.value)}
            rows={6}
            placeholder={"We're hiring a Backend Engineer at Acme! Remote (India). Apply: https://jobs.ashbyhq.com/acme"}
            className="w-full rounded-lg border border-line bg-surface p-3 text-sm placeholder:text-faint focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none"
          />
        </label>
        {post && found && (
          <div className="space-y-4 rounded-xl border border-line p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1.5">
                <span className="text-[13px] font-semibold text-ink">Company</span>
                <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Not found in the post" className={field} />
              </label>
              <label className="space-y-1.5">
                <span className="text-[13px] font-semibold text-ink">Role</span>
                <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Not found in the post" className={field} />
              </label>
            </div>
            <div className="text-sm text-ink-2" role="status">
              {found.companyId ? (
                <p>
                  <span className="font-semibold text-ink">{found.name}</span> is in our company list
                  {found.ats ? ` (jobs from its ${found.ats} board)` : ''}.{' '}
                  {found.jobs.length
                    ? `${found.jobs.length} matching ${found.jobs.length === 1 ? 'role is' : 'roles are'} on its careers page in the last 7 days:`
                    : `No matching role in our last 7 days of its careers-page jobs${found.otherJobs ? ` (${found.otherJobs} other ${found.otherJobs === 1 ? 'role' : 'roles'})` : ''}. It may be older or not posted yet: check the careers page.`}
                </p>
              ) : (
                <p>
                  {company ? <span className="font-semibold text-ink">{company}</span> : 'This company'} is not in our company list yet, so we can't check its careers page. Add it to your watchlist on the Profile page.
                </p>
              )}
              {found.jobs.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {found.jobs.map((j) => (
                    <li key={j.id}>
                      <a href={j.apply_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-ink underline-offset-2 hover:underline">
                        {j.title} <ArrowUpRight className="size-3.5" aria-hidden />
                      </a>
                      <span className="text-muted"> · {j.locations.slice(0, 2).join(', ') || 'location not stated'}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={save} disabled={done} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink px-3 text-[13px] font-semibold text-white hover:bg-[#27272a] disabled:opacity-60">
                {done ? <Check className="size-4" aria-hidden /> : <Bookmark className="size-4" aria-hidden />} {done ? 'Saved' : 'Save to Saved'}
              </button>
              {careers && (
                <a href={careers} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-semibold text-ink-2 hover:bg-subtle">
                  Careers page <ArrowUpRight className="size-4" aria-hidden />
                </a>
              )}
              {post.url && (
                <a href={post.url} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-semibold text-ink-2 hover:bg-subtle">
                  Open the post on {SITE_LABEL[post.source]} <ArrowUpRight className="size-4" aria-hidden />
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </Card>
  )
}

export function PostList({ posts, onRemove }: { posts: SavedPost[]; onRemove: (id: string) => void }) {
  if (!posts.length) return null
  return (
    <ul>
      {posts.map((p) => (
        <li key={p.id} className="flex items-start gap-3 border-t border-line px-5 py-3.5 first:border-t-0">
          <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md bg-subtle text-[11px] font-bold text-ink">{p.source === 'linkedin' ? 'in' : p.source === 'x' ? 'X' : <ClipboardPaste className="size-3.5" />}</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-ink">
              {p.role ?? 'Role not found'} <span className="font-normal text-muted">at</span> {p.company ?? 'unknown company'}
            </p>
            <p className="mt-0.5 line-clamp-2 text-[13px] text-muted">{p.text}</p>
            <p className="mt-1 text-xs text-muted">
              {p.jobIds.length ? `${p.jobIds.length} careers-page ${p.jobIds.length === 1 ? 'job' : 'jobs'} saved with it` : p.companyId ? 'Company in our list; role not seen on its careers page yet' : 'Company not in our list'}
              {p.url && (
                <>
                  {' · '}
                  <a href={p.url} target="_blank" rel="noreferrer" className="font-semibold text-ink hover:underline">
                    Open post
                  </a>
                </>
              )}
            </p>
          </div>
          <button type="button" onClick={() => onRemove(p.id)} aria-label="Remove saved post" className="grid size-8 place-items-center rounded-lg text-faint hover:bg-subtle hover:text-ink">
            <Trash2 className="size-4" />
          </button>
        </li>
      ))}
    </ul>
  )
}

export function Posts({ feed, saved, profile }: PageProps) {
  const { posts, add, remove } = usePosts()
  return (
    <div className="space-y-6">
      <PageHeader title="Hiring posts" sub="Founders often post on LinkedIn and X before a job reaches any board. Find those posts, then check the role on the company's own careers page." />
      <div className="grid gap-6 xl:grid-cols-2">
        <PasteCard feed={feed} saved={saved} onSaved={add} />
        <SearchCard profile={profile} />
      </div>
      <Card className="overflow-hidden">
        <CardHeader title="Saved posts" sub={posts.length ? 'Also listed on the Saved page.' : undefined} />
        {posts.length ? (
          <div className="border-t border-line">
            <PostList posts={posts} onRemove={remove} />
          </div>
        ) : (
          <p className="flex items-center gap-2 border-t border-line px-5 py-6 text-sm text-muted">
            <Search className="size-4" aria-hidden /> Nothing saved yet. Paste a post above.
          </p>
        )}
      </Card>
    </div>
  )
}
