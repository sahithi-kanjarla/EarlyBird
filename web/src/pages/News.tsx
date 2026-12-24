import { ArrowUpRight, Newspaper } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyState, PageHeader } from '../components/Page'
import { Badge, Card, Segmented } from '../components/ui'
import { cx } from '../lib/cx'
import { sinceLabel } from '../lib/fresh'
import { byDay, KIND_LABEL, newsFit, newsMeta, type NewsItem, type NewsKind, type NewsState } from '../lib/news'
import type { Profile } from '../lib/profile'

/** One story: a plain headline, what happened, why it matters, and where it comes from. */
export function NewsRow({ it, now, compact = false, forRole = null }: { it: NewsItem; now: Date; compact?: boolean; forRole?: string | null }) {
  const kind = it.kind && KIND_LABEL[it.kind]
  return (
    <li className={compact ? 'px-4 py-3' : 'px-5 py-4'}>
      <a href={it.url} target="_blank" rel="noreferrer" title={it.headline ? it.title : undefined} className="group inline-flex items-start gap-1 text-ink hover:underline">
        <span className={cx('min-w-0 [overflow-wrap:anywhere]', compact ? 'line-clamp-2 text-sm font-medium' : 'text-base leading-snug font-semibold')}>{it.headline ?? it.title}</span>
        <ArrowUpRight className="mt-1 size-3.5 shrink-0 text-muted group-hover:text-ink" aria-hidden />
      </a>
      {it.summary && <p className={cx('mt-1 max-w-3xl leading-relaxed text-ink-2', compact ? 'line-clamp-2 text-[13px]' : 'text-sm')}>{it.summary}</p>}
      {!compact && it.why && (
        <p className="mt-1.5 max-w-3xl text-sm text-ink-2">
          <span className="font-semibold text-ink">Why it matters:</span> {it.why}
        </p>
      )}
      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        {!compact && kind && <Badge tone="outline">{kind}</Badge>}
        {!compact && forRole && <Badge>For {forRole}</Badge>}
        <span>{newsMeta(it, now)}</span>
        {!compact && !!it.also?.length && (
          <span>
            Also on{' '}
            {it.also.map((a, i) => (
              <span key={a.url}>
                {i > 0 && ', '}
                <a href={a.url} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-2 hover:text-ink">
                  {a.source}
                </a>
              </span>
            ))}
          </span>
        )}
      </p>
    </li>
  )
}

type View = 'all' | 'jobs' | 'funding' | 'tools'
const VIEWS: { id: View; label: string; kinds?: NewsKind[] }[] = [
  { id: 'all', label: 'All' },
  { id: 'jobs', label: 'Jobs', kinds: ['hiring', 'layoffs', 'office'] },
  { id: 'funding', label: 'Funding', kinds: ['funding'] },
  { id: 'tools', label: 'AI and tools', kinds: ['launch', 'skills'] },
]

export function News({ news, now, profile }: { news: NewsState; now: Date; profile: Profile | null }) {
  const [view, setView] = useState<View>('all')
  const items = useMemo(() => (news.status === 'ready' ? news.data.items : []), [news])
  const days = useMemo(() => {
    const kinds = VIEWS.find((v) => v.id === view)?.kinds
    return byDay(items.filter((i) => !kinds || (i.kind && kinds.includes(i.kind))), now, profile)
  }, [items, view, now, profile])
  if (news.status === 'loading') return <PageHeader title="News" sub="Loading…" />
  if (news.status === 'error') return <PageHeader title="News" sub={`Couldn't load: ${news.message}`} />
  const file = news.data
  const older = days.some((d) => d.label !== 'Today')
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={news.sample ? 'Sample data' : `Updated ${sinceLabel(file.generated_at, now)}`}
        title="News"
        sub={`News that helps you find a job: who is hiring, who got money, and new tools.${profile ? ' Stories for your roles come first.' : ''}`}
        actions={<Segmented label="Topic" value={view} options={VIEWS} onChange={setView} />}
      />
      {days.map((d) => (
        <section key={d.key} aria-label={d.label}>
          <h2 className="mb-2.5 text-lg font-semibold text-ink">
            {d.label} {d.items.length > 0 && <span className="text-sm font-normal text-muted">{d.items.length} {d.items.length === 1 ? 'story' : 'stories'}</span>}
          </h2>
          <Card>
            {d.items.length ? (
              <ol className="divide-y divide-line">
                {d.items.map((it) => (
                  <NewsRow key={it.id} it={it} now={now} forRole={newsFit(it, profile)} />
                ))}
              </ol>
            ) : (
              <EmptyState icon={<Newspaper className="size-6" />} title={view === 'all' ? 'Nothing useful yet today' : 'Nothing on this yet today'}>
                We check every 3 hours.{older ? ' Older news is below.' : ''}
              </EmptyState>
            )}
          </Card>
        </section>
      ))}
      <p className="text-xs text-muted">
        From {Object.keys(file.fetched).join(', ')}. Descriptions come from the publisher's own text, in simpler words
        {items.some((i) => i.summary_by === 'llm') ? '. Some are short AI versions, checked against it' : ''}. Open a story to read the original.
      </p>
    </div>
  )
}
