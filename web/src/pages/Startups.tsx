import { ArrowUpRight, SearchX } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { EmptyState, PageHeader } from '../components/Page'
import { AddCompany } from '../components/AddCompany'
import { Badge, Card, CardHeader, Segmented } from '../components/ui'
import { PlacePicker } from '../components/PlacePicker'
import { Select } from '../components/Select'
import { LoadError, Waiting } from '../components/Widget'
import { cx } from '../lib/cx'
import { sinceLabel } from '../lib/fresh'
import { shortPlace } from '../lib/labels'
import type { ProfileStore } from '../lib/profile'
import {
  applyProfile,
  byAge,
  DEFAULT_STARTUP_FILTERS,
  filterStartups,
  isHiring,
  jobsOf,
  money,
  newSince,
  plainAmount,
  rankStartups,
  STAGE_LABEL,
  ycPage,
  useLazyFile,
  VERIFY_TEXT,
  type HiringCompany,
  type HiringFile,
  type StageFilter,
  type Startup,
  type StartupFilters,
  type StartupsFile,
} from '../lib/startups'
import type { PageProps } from './types'

const PLACES = ['India', 'Bengaluru', 'Hyderabad', 'Mumbai', 'Delhi', 'Pune', 'US', 'Europe', 'Remote']
const STAGES: { id: StageFilter; label: string }[] = [
  { id: 'all', label: 'any' },
  { id: 'early', label: 'Early' },
  { id: 'seed', label: 'Seed' },
  { id: 'series_a_b', label: 'Series A–B' },
]
const TABS: { id: Tab; label: string }[] = [
  { id: 'startups', label: 'Startups' },
  { id: 'hiring', label: 'All companies we check' },
]
type Tab = 'startups' | 'hiring'
const PAGE = 40
const FIRST = 12 // rows of "New today" and "This week" shown before "Show more"
const REGION_NAME: Record<string, string> = { india: 'India', us: 'US', europe: 'Europe', other: 'Elsewhere' }

const dayLabel = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** Calls `onSeen` when scrolled into view; also a button, for keyboards and old browsers. */
function More({ left, onSeen, auto }: { left: number; onSeen: () => void; auto: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const seen = useRef(onSeen)
  useEffect(() => {
    seen.current = onSeen
  })
  useEffect(() => {
    if (!auto || !ref.current || !('IntersectionObserver' in window)) return
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && seen.current(), { rootMargin: '400px' })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [auto, left])
  return (
    <div ref={ref} className="border-t border-line p-3 text-center">
      <button type="button" onClick={onSeen} className="h-9 rounded-lg border border-line px-4 text-[13px] font-semibold text-ink-2 hover:bg-subtle">
        Show {Math.min(PAGE, left)} more of {left}
      </button>
    </div>
  )
}

/** One dated block ("New today"), with its rows drawn a part at a time. */
function Section<T>({ title, note, items, first, auto = false, empty, row }: { title: string; note?: string; items: T[]; first: number; auto?: boolean; empty?: ReactNode; row: (x: T) => ReactNode }) {
  const [limit, setLimit] = useState(first)
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-line px-5 py-3">
        <h2 className="text-sm font-semibold text-ink">
          {title} <span className="font-normal text-muted">({items.length})</span>
        </h2>
        {note && <p className="text-[13px] text-muted">{note}</p>}
      </div>
      {items.length ? <ul>{items.slice(0, limit).map(row)}</ul> : <p className="px-5 py-4 text-sm text-muted">{empty ?? 'None match your filters.'}</p>}
      {items.length > limit && <More left={items.length - limit} auto={auto} onSeen={() => setLimit((l) => l + PAGE)} />}
    </Card>
  )
}

function HiringRow({ c }: { c: HiringCompany }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-5 py-3 last:border-b-0">
      <div className="min-w-0">
        <h3 className="inline text-[15px] font-semibold text-ink">{c.name}</h3>{' '}
        {c.website && (
          <a href={c.website} target="_blank" rel="noreferrer" className="text-[13px] text-muted hover:text-ink">
            {c.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}
          </a>
        )}
        {!c.verified && <span className="text-[13px] text-muted"> · not verified yet</span>}
      </div>
      <p className="text-[13px] text-muted">
        {c.added && `Added ${dayLabel(c.added)} · `}
        {c.board ? (
          <a href={c.board} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand hover:underline">
            {c.roles} open {c.roles === 1 ? 'job' : 'jobs'}
            <ArrowUpRight className="size-3" aria-hidden />
          </a>
        ) : (
          `${c.roles} open`
        )}
      </p>
    </li>
  )
}

/** Companies on our list with jobs for you, by the day we added them. */
function Hiring({ now, profileStore }: { now: Date; profileStore: ProfileStore }) {
  const file = useLazyFile<HiringFile>('hiring_companies.json', true)
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const parts = useMemo(() => {
    const all = file.status === 'ready' ? file.data.companies : []
    return byAge(q ? all.filter((c) => `${c.name} ${c.id}`.toLowerCase().includes(q)) : all, now, (c) => c.added)
  }, [file, q, now])
  if (file.status !== 'ready') {
    return <Card className="p-6 text-sm text-muted">{file.status === 'loading' ? 'Loading companies…' : 'The company list is not here yet. It comes with the next jobs update.'}</Card>
  }
  const row = (c: HiringCompany) => <HiringRow key={c.id} c={c} />
  return (
    <>
      <Card>
        <CardHeader title="Add a company" sub="Know one that is missing? Paste its website or careers link." />
        <div className="px-5 pb-5">
          <AddCompany profileStore={profileStore} />
        </div>
      </Card>
      <Card className="p-4">
        <SearchBox value={query} onChange={setQuery} placeholder="Search companies" />
      </Card>
      <Section key={`t${q}`} title="New today" items={parts.today} first={FIRST} row={row} empty="No company added in the last 24 hours." />
      <Section key={`w${q}`} title="This week" items={parts.week} first={FIRST} row={row} empty="Nothing else this week." />
      <Section key={`o${q}`} title="Older" items={parts.older} first={PAGE} auto row={row} empty="Nothing older yet." />
    </>
  )
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      className="h-10 w-full min-w-0 rounded-lg border border-line-strong bg-surface px-3 text-sm focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none sm:max-w-xs"
    />
  )
}

function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: string }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      aria-pressed={on}
      className={cx('h-10 rounded-lg border px-3 text-[13px] font-medium whitespace-nowrap', on ? 'border-ink bg-ink text-white' : 'border-line-strong text-ink-2 hover:border-ink')}
    >
      {children}
    </button>
  )
}

/** "Seed stage · $4.5M raised · 10 people": what is known, in one line. */
function factLine(s: Startup): string {
  const latest = s.rounds?.[0]
  const raised = latest?.amount_text ? `raised ${plainAmount(latest.amount_text)}` : s.total_raised_usd ? `raised ${money(s.total_raised_usd)}` : null
  const line = [s.stage && s.stage !== 'round' && (STAGE_LABEL[s.stage] ?? s.stage), raised, s.team_size && `${s.team_size} ${s.team_size === 1 ? 'person' : 'people'}`, s.batch && s.batch.replace(/^YC /, 'Y Combinator ')].filter(Boolean).join(' · ')
  return line && line[0].toUpperCase() + line.slice(1)
}

function StartupCard({ s, feed, now, openJob }: { s: Startup } & Pick<PageProps, 'feed' | 'now' | 'openJob'>) {
  const jobs = jobsOf(s, feed)
  const latest = s.rounds?.[0]
  const facts = factLine(s)
  const careers = s.board?.url
    ? { url: s.board.url, text: s.board.matched_by === 'name' ? 'Maybe its jobs page (same name, check it)' : s.open_roles ? `${s.open_roles} open ${s.open_roles === 1 ? 'job' : 'jobs'}` : 'Careers page' }
    : isHiring(s) && ycPage(s)
      ? { url: `${ycPage(s)}/jobs`, text: 'Hiring: jobs on Y Combinator' }
      : null
  return (
    <li className="border-b border-line px-5 py-4 last:border-b-0">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h3 className="text-[15px] font-semibold text-ink">
          {s.website ? (
            <a href={s.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">
              {s.name} <ArrowUpRight className="size-3.5 text-muted" aria-hidden />
            </a>
          ) : (
            s.name
          )}
        </h3>
        {(s.location || s.region !== 'unknown') && <span className="text-[13px] text-muted">{s.location ? shortPlace(s.location) : (REGION_NAME[s.region] ?? s.region)}</span>}
        {s.hidden && <Badge>Little known</Badge>}
      </div>
      {s.one_liner && <p className="mt-1 text-sm text-ink-2">{s.one_liner}</p>}
      {facts && <p className="mt-1 text-[13px] text-muted">{facts}</p>}
      {(careers || !!s.founders?.length) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
          {careers && (
            <a href={careers.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 py-1 font-semibold text-ink underline underline-offset-2 hover:no-underline">
              {careers.text} <ArrowUpRight className="size-3.5" aria-hidden />
            </a>
          )}
          {!!s.founders?.length && (
            <span className="text-ink-2">
              Founders:{' '}
              {s.founders.map((f, i) => (
                <span key={f.name}>
                  {f.url ? (
                    <a href={f.url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:no-underline">
                      {f.name}
                    </a>
                  ) : (
                    f.name
                  )}
                  {i < s.founders!.length - 1 && ', '}
                </span>
              ))}
            </span>
          )}
        </div>
      )}
      {jobs.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2" aria-label={`Jobs at ${s.name}`}>
          {jobs.slice(0, 4).map((j) => (
            <li key={j.id} className="max-w-full">
              <button type="button" onClick={() => openJob(j)} className="h-9 max-w-full truncate rounded-lg border border-line-strong px-3 text-[13px] text-ink-2 hover:border-ink hover:text-ink sm:max-w-72">
                {j.title}
              </button>
            </li>
          ))}
        </ul>
      )}
      <details className="mt-1.5 text-[13px] text-muted">
        <summary className="inline-block cursor-pointer py-1 hover:text-ink">How we know</summary>
        <ul className="mt-1 space-y-1">
          <li>{VERIFY_TEXT[s.verification]}.</li>
          {latest && (
            <li>
              Last funding: {STAGE_LABEL[latest.round] ?? latest.round}
              {latest.amount_text && ` of ${plainAmount(latest.amount_text)}`}
              {latest.investors?.length ? ` from ${latest.investors.join(', ')}` : ''}
              {latest.announced_at && `, ${sinceLabel(latest.announced_at, now)}`}.
            </li>
          )}
          {!!s.hidden_reasons?.length && <li>{s.hidden_reasons.join(', ')}.</li>}
          <li>
            {s.first_seen_at && `Found ${dayLabel(s.first_seen_at)}. `}Source:{' '}
            {s.sources.slice(0, 3).map((src, i) => (
              <span key={src.url}>
                <a href={src.url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">
                  {src.publisher}
                </a>
                {i < Math.min(3, s.sources.length) - 1 && ', '}
              </span>
            ))}
          </li>
        </ul>
      </details>
    </li>
  )
}

export function Startups({ feed, now, openJob, profile, startups, profileStore }: PageProps & { profileStore: ProfileStore }) {
  const [tab, setTab] = useState<Tab>('startups')
  const [filters, setFilters] = useState<StartupFilters>(DEFAULT_STARTUP_FILTERS)
  const set = (p: Partial<StartupFilters>) => setFilters((f) => ({ ...f, ...p }))
  const ready = startups.status === 'ready' ? startups.data : null
  const hasOlder = !!ready?.older
  // The new and best startups show at once; the rest of the archive arrives right after.
  const older = useLazyFile<Pick<StartupsFile, 'startups'>>('startups_older.json', hasOlder)
  const all = useMemo(() => {
    const rows = [...(ready?.startups ?? []), ...(older.status === 'ready' ? older.data.startups : [])]
    const once = [...new Map(rows.map((s) => [s.id, s])).values()]
    return rankStartups(applyProfile(once, profile), profile)
  }, [ready, older, profile])
  const list = useMemo(() => filterStartups(all, filters), [all, filters])
  const parts = useMemo(() => byAge(list, now, newSince, (s) => s.first_seen_at), [list, now])
  const tabs = <Segmented label="Show" value={tab} options={TABS} onChange={setTab} />

  if (tab === 'hiring') {
    return (
      <div className="space-y-6">
        <PageHeader title="Companies we check" sub="Every company on our list with an open job in India, or a remote one open to India. Newest first." actions={tabs} />
        <Hiring now={now} profileStore={profileStore} />
      </div>
    )
  }
  if (startups.status !== 'ready') {
    return (
      <div className="space-y-6">
        <PageHeader title="Startups" actions={tabs} />
        <Card className="pt-4">{startups.status === 'loading' ? <Waiting rows={6} label="Loading startups" /> : <LoadError what="the startups" />}</Card>
      </div>
    )
  }
  const { data, sample } = startups
  const total = Math.max(data.count, all.length)
  const key = JSON.stringify(filters) // new filters start each section from its first rows
  const row = (s: Startup) => <StartupCard key={s.id} s={s} feed={feed} now={now} openJob={openJob} />
  return (
    <div className="space-y-6">
      <PageHeader title="Startups" sub={`Young companies you can write to, from funding news and investor lists. ${sample ? 'Sample data.' : `Updated ${sinceLabel(data.generated_at, now)}.`}`} actions={tabs} />
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox value={filters.query} onChange={(query) => set({ query })} placeholder="Name, field or city" />
          <Toggle on={filters.hiringOnly} onChange={(v) => set({ hiringOnly: v })}>
            Hiring now
          </Toggle>
          <Toggle on={filters.hiddenOnly} onChange={(v) => set({ hiddenOnly: v })}>
            Little known
          </Toggle>
          <Toggle on={filters.yc} onChange={(v) => set({ yc: v })}>
            Y Combinator
          </Toggle>
          <Select label="Stage" value={filters.stage} options={STAGES} onChange={(stage) => set({ stage })} />
        </div>
        <PlacePicker inline value={filters.places} onChange={(places) => set({ places })} common={PLACES} />
        <p className="text-sm text-muted" aria-live="polite">
          <span className="font-semibold text-ink">{list.length}</span> of {total} startups
          {older.status === 'loading' && ' · loading older ones…'}
          {(older.status === 'error' || older.status === 'missing') && ' · the older ones could not be loaded, reload to try again'}
        </p>
      </Card>
      {list.length || older.status === 'loading' ? (
        <>
          <Section key={`t${key}`} title="New today" items={parts.today} first={FIRST} row={row} empty="No new startup in the last 24 hours that matches." />
          <Section key={`w${key}`} title="This week" items={parts.week} first={FIRST} row={row} empty="Nothing else this week that matches." />
          <Section key={`o${key}`} title="Older" items={parts.older} first={PAGE} auto row={row} empty="Nothing older that matches." />
        </>
      ) : (
        <Card>
          <EmptyState icon={<SearchX className="size-5" />} title="No startups match">
            <p>Try another word, other places or stage, or turn off a filter.</p>
          </EmptyState>
        </Card>
      )}
      <details className="rounded-xl border border-line bg-surface p-5 text-[13px] text-muted">
        <summary className="cursor-pointer text-sm font-semibold text-ink">Where these come from</summary>
        <p className="mt-2">"Little known" means a small team with little news about it, so fewer people write to them. Founders are shown only when an investor's page or a filing names them. We never guess emails.</p>
        <p className="mt-2">
          {Object.entries(data.sources)
            .map(([k, v]) => `${k} ${v}`)
            .join(' · ')}
        </p>
        {!!data.problems?.length && <p className="mt-2">Not read this time: {data.problems.join('; ')}</p>}
      </details>
    </div>
  )
}
