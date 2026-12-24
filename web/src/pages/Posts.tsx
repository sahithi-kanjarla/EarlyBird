import { ArrowUpRight, Bookmark, Check, ChevronRight, ClipboardPaste, Megaphone, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { CompanyLogo } from '../components/CompanyLogo'
import { EmptyState } from '../components/Page'
import { Badge, Card, CardHeader, Segmented } from '../components/ui'
import { FEED_URL } from '../lib/config'
import { sinceLabel } from '../lib/fresh'
import { filterPosts, postedLabel, SITE_NAME, sitesIn, useLivePosts, type LivePost, type PostSite } from '../lib/livePosts'
import { boardUrl, loadCompanyIndex, lookupCompany, parsePost, searchLinks, usePosts, wantedRoles, type IndexRow, type SavedPost } from '../lib/posts'
import type { PageProps } from './types'

const SITE_LABEL = { linkedin: 'LinkedIn', x: 'X', other: 'a link' }
const field = 'h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none'

function SearchCard({ profile }: Pick<PageProps, 'profile'>) {
  const links = searchLinks(profile)
  const roles = [...new Set(links.map((l) => l.role))]
  const mine = wantedRoles(profile).length > 0
  return (
    <Card>
      <CardHeader title="Search LinkedIn and X for your roles" sub="Opens a search for people hiring, newest first, last 24 hours on LinkedIn. Made from the roles, places and level in your profile." />
      <ul className="divide-y divide-line border-t border-line">
        {roles.map((role) => (
          <li key={role} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
            <span className="min-w-40 flex-1 text-sm font-semibold text-ink [overflow-wrap:anywhere]">{role}</span>
            <span className="flex flex-wrap gap-2">
              {links
                .filter((l) => l.role === role)
                .map((l) => (
                  <a key={l.url} href={l.url} target="_blank" rel="noreferrer" aria-label={`${role}: ${l.kind === 'level' ? `${l.label} on LinkedIn` : l.label} (opens in a new tab)`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium text-ink-2 hover:border-ink hover:text-ink">
                    {l.label} <ArrowUpRight className="size-3.5 text-faint" aria-hidden />
                  </a>
                ))}
            </span>
          </li>
        ))}
      </ul>
      <p className="border-t border-line px-5 py-3 text-[13px] text-muted">
        {mine ? 'Want other searches? ' : 'This is an example. '}
        <a href="#/profile" className="font-semibold text-ink hover:underline">
          {mine ? 'Change your roles or places' : 'Add your roles and places'}
        </a>
      </p>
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
                    ? `${found.jobs.length} matching ${found.jobs.length === 1 ? 'role is' : 'roles are'} on its careers page in the last 30 days:`
                    : `No matching role in our last 30 days of its careers-page jobs${found.otherJobs ? ` (${found.otherJobs} other ${found.otherJobs === 1 ? 'role' : 'roles'})` : ''}. It may be older or not posted yet: check the careers page.`}
                </p>
              ) : (
                <p>
                  {company ? <span className="font-semibold text-ink">{company}</span> : 'This company'} is not in our company list yet, so we can't check its careers page. You can add it on the Startups page, under Companies hiring.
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
                {done ? <Check className="size-4" aria-hidden /> : <Bookmark className="size-4" aria-hidden />} {done ? 'Saved' : 'Save'}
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

const PAGE = 40

/** One post: the whole row opens the original in a new tab. */
export function LivePostRow({ post, now }: { post: LivePost; now: Date }) {
  return (
    <li className="border-t border-line first:border-t-0">
      <a href={post.url} target="_blank" rel="noreferrer" className="group flex items-center gap-4 px-5 py-4 transition-colors hover:bg-subtle/60 focus-visible:-outline-offset-2">
        {post.company ? (
          <CompanyLogo name={post.company} size="md" />
        ) : (
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-subtle text-muted ring-1 ring-line ring-inset" aria-hidden>
            <Megaphone className="size-4" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-snug font-semibold text-ink">
            {post.role}
            {!!post.more_roles && <span className="font-normal text-muted"> +{post.more_roles} more</span>}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
            <span className={post.company ? 'font-medium text-ink-2' : ''}>{post.company ?? 'Company named in the post'}</span>
            {post.place && <span>{post.place}</span>}
            {post.remote && <Badge>{post.remote_open && post.place !== 'India' ? 'Remote, worldwide' : 'Remote'}</Badge>}
            {post.level === 'fresher' && <Badge tone="outline">Freshers</Badge>}
            {post.level === 'senior' && <Badge tone="outline">Senior</Badge>}
            {post.by === 'shared' && <Badge tone="outline">Shared by someone else</Badge>}
            <span>{postedLabel(post.posted_at, now)}</span>
            <span>on {SITE_NAME[post.site]}</span>
          </p>
        </div>
        <ChevronRight className="size-5 shrink-0 text-faint transition-colors group-hover:text-ink" aria-hidden />
        <span className="sr-only">(opens the post in a new tab)</span>
      </a>
    </li>
  )
}

function LivePosts({ profile, now, children }: Pick<PageProps, 'profile' | 'now'> & { children: ReactNode }) {
  const state = useLivePosts()
  const [mine, setMine] = useState<'mine' | 'all'>('mine')
  const [by, setBy] = useState<'hirer' | 'all'>('hirer')
  const [site, setSite] = useState<PostSite | 'all'>('all')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const posts = useMemo(() => (state.status === 'ready' ? state.data.posts : []), [state])
  const shown = useMemo(() => filterPosts(posts, { mine: mine === 'mine', site, shared: by === 'all', query }, profile), [posts, mine, by, site, query, profile])
  const sites = sitesIn(posts)

  if (state.status === 'loading') return <div className="h-96 animate-pulse rounded-2xl bg-line/40" aria-label="Loading posts" />
  if (state.status === 'error') return <p className="text-sm text-muted">Couldn't load the posts: {state.message}. Reload to try again.</p>
  return (
    <section className="space-y-5">
      <div>
        <h1 className="text-[32px] leading-10 font-semibold tracking-[-0.03em] text-ink sm:text-[40px] sm:leading-[48px]">
          {posts.length ? `${shown.length} live ${shown.length === 1 ? 'opening' : 'openings'}` : 'Hiring posts'}
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Written by the person or team hiring, newest first, so you can reply to them. They are posts, not verified jobs: check the company before you apply. A plain "Remote" doesn't say from where, so ask if India is fine.
          {state.data.generated_at && ` Checked ${sinceLabel(state.data.generated_at, now)}.`}
        </p>
      </div>
      {children}
      {posts.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Segmented
            label="Which posts"
            value={mine}
            onChange={setMine}
            options={[
              { id: 'mine', label: profile ? 'My roles' : 'Not senior' },
              { id: 'all', label: 'All roles' },
            ]}
          />
          <Segmented
            label="Posted by"
            value={by}
            onChange={setBy}
            options={[
              { id: 'hirer', label: 'By the hirer' },
              { id: 'all', label: 'Also shared by others' },
            ]}
          />
          {sites.length > 1 && (
            <div className="max-w-full overflow-x-auto">
              <Segmented label="Source" value={site} onChange={setSite} options={[{ id: 'all', label: 'All sources' }, ...sites.map((s) => ({ id: s, label: SITE_NAME[s] }))]} />
            </div>
          )}
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Role, company, skill or city" aria-label="Search posts" className={`${field} sm:w-64`} />
        </div>
      )}
      <Card className="overflow-hidden rounded-2xl">
        {shown.length ? (
          <>
            <ul>
              {shown.slice(0, limit).map((p) => (
                <LivePostRow key={p.id} post={p} now={now} />
              ))}
            </ul>
            {shown.length > limit && (
              <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="block w-full border-t border-line py-3 text-[13px] font-semibold text-ink-2 hover:bg-subtle">
                Show {Math.min(PAGE, shown.length - limit)} more
              </button>
            )}
          </>
        ) : (
          <EmptyState icon={<Megaphone className="size-5" />} title={posts.length ? 'No post fits these filters' : 'No posts yet'}>
            {posts.length ? 'Choose "All roles" or "Also shared by others", or clear the search.' : 'The hourly run collects them. Until then, use the searches above.'}
          </EmptyState>
        )}
      </Card>
    </section>
  )
}

export function Posts({ feed, saved, profile, now }: PageProps) {
  const { posts, add, remove } = usePosts()
  return (
    <div className="space-y-10">
      <LivePosts profile={profile} now={now}>
        <SearchCard profile={profile} />
      </LivePosts>
      <PasteCard feed={feed} saved={saved} onSaved={add} />
      {posts.length > 0 && (
        <Card className="overflow-hidden">
          <CardHeader title="Saved posts" sub="Also listed on the Tracker page." />
          <div className="border-t border-line">
            <PostList posts={posts} onRemove={remove} />
          </div>
        </Card>
      )}
    </div>
  )
}
