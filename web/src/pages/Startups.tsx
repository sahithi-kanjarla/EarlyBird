import { ArrowUpRight, Briefcase, Rocket, SearchX, ShieldCheck, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyState, PageHeader } from '../components/Page'
import { Badge, Card, Segmented } from '../components/ui'
import { PlacePicker } from '../components/PlacePicker'
import { cx } from '../lib/cx'
import { sinceLabel } from '../lib/fresh'
import {
  applyProfile,
  DEFAULT_STARTUP_FILTERS,
  filterStartups,
  isHiring,
  jobsOf,
  money,
  rankStartups,
  STAGE_LABEL,
  ycPage,
  VERIFY_TEXT,
  type StageFilter,
  type Startup,
  type StartupFilters,
} from '../lib/startups'
import type { PageProps } from './types'

const PLACES = ['India', 'Bengaluru', 'Hyderabad', 'Mumbai', 'Delhi', 'Pune', 'US', 'Europe', 'Remote']
const STAGES: { id: StageFilter; label: string }[] = [
  { id: 'all', label: 'Any stage' },
  { id: 'early', label: 'Early' },
  { id: 'seed', label: 'Seed' },
  { id: 'series_a_b', label: 'Series A–B' },
]
const PAGE = 40
const REGION_NAME: Record<string, string> = { india: 'India', us: 'US', europe: 'Europe', other: 'Elsewhere' }

function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: string }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      aria-pressed={on}
      className={cx('h-9 rounded-lg border px-3 text-[13px] font-medium whitespace-nowrap', on ? 'border-ink bg-ink text-white' : 'border-line text-ink-2 hover:bg-subtle')}
    >
      {children}
    </button>
  )
}

function Facts({ s }: { s: Startup }) {
  const latest = s.rounds?.[0]
  return (
    <div className="flex flex-wrap gap-1.5">
      {s.hidden && <Badge tone="fresh">Hidden · {s.hidden_score}</Badge>}
      {s.stage && <Badge>{STAGE_LABEL[s.stage] ?? s.stage}</Badge>}
      {latest?.amount_text ? <Badge>{latest.amount_text}</Badge> : s.total_raised_usd ? <Badge>{money(s.total_raised_usd)} raised</Badge> : null}
      {s.team_size ? <Badge tone="outline">{s.team_size} people</Badge> : null}
      {s.batch && <Badge tone="outline">{s.batch}</Badge>}
      <span title={VERIFY_TEXT[s.verification]}>
        <Badge tone={s.verification === 'verified' ? 'leaf' : 'outline'}>
          {s.verification === 'verified' && <ShieldCheck className="size-3" aria-hidden />}
          {s.verification}
        </Badge>
      </span>
    </div>
  )
}

function StartupCard({ s, feed, now, openJob }: { s: Startup } & Pick<PageProps, 'feed' | 'now' | 'openJob'>) {
  const jobs = jobsOf(s, feed)
  const latest = s.rounds?.[0]
  return (
    <li className="border-b border-line px-5 py-4 last:border-b-0">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h3 className="text-[15px] font-semibold text-ink">{s.name}</h3>
            {s.website && (
              <a href={s.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[13px] text-muted hover:text-ink">
                {s.website.replace(/^https?:\/\//, '')}
                <ArrowUpRight className="size-3" aria-hidden />
              </a>
            )}
            {(s.location || s.region !== 'unknown') && <span className="text-[13px] text-muted">· {s.location || REGION_NAME[s.region] || s.region}</span>}
          </div>
          {s.one_liner && <p className="mt-1 text-sm text-ink-2">{s.one_liner}</p>}
        </div>
        <Facts s={s} />
      </div>

      {!!s.hidden_reasons?.length && <p className="mt-2 text-[13px] text-muted">{s.hidden_reasons.join(' · ')}</p>}

      {latest && (
        <p className="mt-2 text-[13px] text-ink-2">
          {STAGE_LABEL[latest.round] ?? latest.round}
          {latest.amount_text && ` of ${latest.amount_text}`}
          {latest.investors?.length ? ` from ${latest.investors.join(', ')}` : ''}
          {latest.announced_at && <span className="text-muted"> · {sinceLabel(latest.announced_at, now)}</span>}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
        {s.board?.url ? (
          <a href={s.board.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand hover:underline">
            <Briefcase className="size-3.5" aria-hidden />
            {s.board.matched_by === 'name' ? 'Possible job board (same name, check it)' : `Careers page${s.open_roles ? ` · ${s.open_roles} open` : ''}`}
          </a>
        ) : isHiring(s) && ycPage(s) ? (
          <a href={`${ycPage(s)}/jobs`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand hover:underline">
            <Briefcase className="size-3.5" aria-hidden />
            Hiring: see its jobs on Y Combinator
          </a>
        ) : isHiring(s) ? (
          <span className="text-ink-2">Hiring, per its accelerator profile (no careers page we check yet)</span>
        ) : null}
        {!!s.founders?.length && (
          <span className="inline-flex flex-wrap items-center gap-x-1.5 text-ink-2">
            <Users className="size-3.5 text-muted" aria-hidden />
            {s.founders.map((f, i) => (
              <span key={f.name}>
                {f.url ? (
                  <a href={f.url} target="_blank" rel="noreferrer" className="hover:underline">
                    {f.name}
                  </a>
                ) : (
                  f.name
                )}
                {i < s.founders!.length - 1 && ','}
              </span>
            ))}
          </span>
        )}
        <span className="text-muted">
          Source:{' '}
          {s.sources.slice(0, 3).map((src, i) => (
            <span key={src.url}>
              <a href={src.url} target="_blank" rel="noreferrer" className="hover:text-ink hover:underline">
                {src.publisher}
              </a>
              {i < Math.min(3, s.sources.length) - 1 && ', '}
            </span>
          ))}
        </span>
      </div>

      {jobs.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2">
          {jobs.slice(0, 4).map((j) => (
            <li key={j.id}>
              <button type="button" onClick={() => openJob(j)} className="h-8 max-w-72 truncate rounded-lg border border-line px-3 text-[13px] text-ink-2 hover:border-ink hover:text-ink">
                {j.title}
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

export function Startups({ feed, now, openJob, profile, startups }: PageProps) {
  const [filters, setFilters] = useState<StartupFilters>(DEFAULT_STARTUP_FILTERS)
  const [limit, setLimit] = useState(PAGE)
  const set = (p: Partial<StartupFilters>) => {
    setFilters((f) => ({ ...f, ...p }))
    setLimit(PAGE)
  }
  const all = useMemo(() => (startups.status === 'ready' ? rankStartups(applyProfile(startups.data.startups, profile), profile) : []), [startups, profile])
  const list = useMemo(() => filterStartups(all, filters), [all, filters])

  if (startups.status !== 'ready') {
    return (
      <div className="space-y-6">
        <PageHeader title="Startups" />
        <Card className="p-6 text-sm text-muted">{startups.status === 'loading' ? 'Loading startups…' : `Couldn't load startups: ${startups.message}`}</Card>
      </div>
    )
  }
  const { data, sample } = startups
  const hiddenCount = all.filter((s) => s.hidden).length
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={sample ? 'Sample data: run `python -m pipeline startups` for real startups' : `Updated ${sinceLabel(data.generated_at, now)}`}
        title="Startups"
        sub="Young companies from funding news, SEC filings and accelerator portfolios. Hidden ones are small, quiet and real: a reported round, a filing or open roles."
      />
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={filters.query}
            onChange={(e) => set({ query: e.target.value })}
            placeholder="Search name, domain, city"
            aria-label="Search startups"
            className="h-9 min-w-0 flex-1 basis-full rounded-lg border border-line bg-surface px-3 text-sm focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none sm:max-w-xs sm:basis-auto"
          />
          <Toggle on={filters.hiddenOnly} onChange={(v) => set({ hiddenOnly: v })}>{`Hidden only (${hiddenCount})`}</Toggle>
          <Toggle on={filters.hiringOnly} onChange={(v) => set({ hiringOnly: v })}>
            Hiring
          </Toggle>
          {/* Few YC companies count as hidden, so picking YC shows all of them. */}
          <Toggle on={filters.yc} onChange={(v) => set(v ? { yc: true, hiddenOnly: false } : { yc: false })}>
            Y Combinator
          </Toggle>
        </div>
        <PlacePicker inline value={filters.places} onChange={(places) => set({ places })} common={PLACES} />
        <div className="flex flex-wrap gap-2 overflow-x-auto">
          <Segmented label="Stage" value={filters.stage} options={STAGES} onChange={(stage) => set({ stage })} />
        </div>
      </Card>
      <Card className="overflow-hidden">
        <p className="border-b border-line px-5 py-3 text-sm text-muted" aria-live="polite">
          <span className="font-semibold text-ink">{list.length}</span> of {all.length} startups
        </p>
        {list.length ? (
          <ul>
            {list.slice(0, limit).map((s) => (
              <StartupCard key={s.id} s={s} feed={feed} now={now} openJob={openJob} />
            ))}
          </ul>
        ) : (
          <EmptyState icon={<SearchX className="size-5" />} title="No startups match">
            <p>Try other places or another stage, or turn off “Hidden only”.</p>
          </EmptyState>
        )}
        {list.length > limit && (
          <div className="border-t border-line p-3 text-center">
            <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="h-9 rounded-lg border border-line px-4 text-[13px] font-semibold text-ink-2 hover:bg-subtle">
              Show {Math.min(PAGE, list.length - limit)} more
            </button>
          </div>
        )}
      </Card>
      <Card className="p-5 text-[13px] text-muted">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
          <Rocket className="size-4" aria-hidden /> Where these come from
        </h2>
        <p className="mt-1.5">
          {Object.entries(data.sources)
            .map(([k, v]) => `${k} ${v}`)
            .join(' · ')}
        </p>
        <p className="mt-1.5">
          Founders are shown only when a portfolio page or filing names them, with the link it gives. We never guess emails. Funding: verified = a filing or the investor’s own page; likely = two or more news sites;
          unconfirmed = one report.
        </p>
        {!!data.problems?.length && <p className="mt-1.5">Not read this time: {data.problems.join('; ')}</p>}
      </Card>
    </div>
  )
}
