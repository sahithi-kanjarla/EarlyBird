import { ArrowUpRight, MessageSquare, Newspaper } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyState, PageHeader } from '../components/Page'
import { Badge, Card, Segmented } from '../components/ui'
import { cx } from '../lib/cx'
import { sinceLabel } from '../lib/fresh'
import { byDay, hostOf, KIND_LABEL, newsMeta, type NewsItem, type NewsState } from '../lib/news'

export function NewsRow({ it, now, compact = false }: { it: NewsItem; now: Date; compact?: boolean }) {
  const big = !compact && it.kind === 'release'
  return (
    <li className={compact ? 'px-4 py-3' : 'px-5 py-4'}>
      <a href={it.url} target="_blank" rel="noreferrer" title={it.headline ? it.title : undefined} className="group inline-flex items-start gap-1 text-ink hover:underline">
        <span className={cx('min-w-0 [overflow-wrap:anywhere]', compact ? 'line-clamp-2 text-sm font-medium' : big ? 'text-lg leading-snug font-semibold tracking-[-0.01em]' : 'text-[15px] leading-snug font-semibold')}>{it.headline ?? it.title}</span>
        <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-muted group-hover:text-ink" aria-hidden />
      </a>
      {!compact && it.summary && <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-2">{it.summary}</p>}
      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        {!compact && it.kind && <Badge tone={it.kind === 'release' ? 'plain' : 'outline'}>{KIND_LABEL[it.kind]}</Badge>}
        <span>{newsMeta(it, now)}</span>
        {!compact && it.source === 'Hacker News' && hostOf(it.url) && <span>· {hostOf(it.url)}</span>}
        {!compact && it.discussion && (
          <a href={it.discussion} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-ink hover:underline">
            <MessageSquare className="size-3" aria-hidden />
            {it.comments ?? 0} comments on Hacker News
          </a>
        )}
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

type View = 'all' | 'ai' | 'dev'
const VIEWS: { id: View; label: string }[] = [
  { id: 'all', label: 'Everything' },
  { id: 'ai', label: 'AI' },
  { id: 'dev', label: 'Developer tools' },
]
const inView = (it: NewsItem, v: View) => v === 'all' || (v === 'ai' ? it.kind === 'ai' || it.kind === 'release' : it.kind === 'dev')

export function News({ news, now }: { news: NewsState; now: Date }) {
  const [view, setView] = useState<View>('all')
  const items = useMemo(() => (news.status === 'ready' ? news.data.items : []), [news])
  const days = useMemo(() => byDay(items.filter((i) => inView(i, view)), now), [items, view, now])
  if (news.status === 'loading') return <PageHeader title="Tech news" sub="Loading…" />
  if (news.status === 'error') return <PageHeader title="Tech news" sub={`Couldn't load: ${news.message}`} />
  const file = news.data
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={news.sample ? 'Sample data' : `Updated ${sinceLabel(file.generated_at, now)}`}
        title="Tech news"
        sub="What people in tech are talking about, AI first. Biggest stories of each day on top, the last 7 days below."
        actions={<Segmented label="Topic" value={view} options={VIEWS} onChange={setView} />}
      />
      {days.length ? (
        days.map((d) => (
          <section key={d.key} aria-label={d.label}>
            <h2 className="mb-2.5 text-[15px] font-semibold text-ink">
              {d.label} <span className="font-normal text-muted">· {d.items.length} {d.items.length === 1 ? 'story' : 'stories'}</span>
            </h2>
            <Card>
              <ol className="divide-y divide-line">
                {d.items.map((it) => (
                  <NewsRow key={it.id} it={it} now={now} />
                ))}
              </ol>
            </Card>
          </section>
        ))
      ) : (
        <Card>
          <EmptyState icon={<Newspaper className="size-6" />} title={items.length ? 'Nothing on this topic this week' : 'No headlines yet'}>
            {items.length ? 'Choose "Everything" to see the rest.' : 'The next run fetches them.'}
          </EmptyState>
        </Card>
      )}
      <p className="text-xs text-muted">
        From {Object.keys(file.fetched).join(', ')}. Summaries are the publisher's own words
        {items.some((i) => i.summary_by === 'llm') ? ', or a short AI version checked against them' : ''}.
      </p>
    </div>
  )
}
