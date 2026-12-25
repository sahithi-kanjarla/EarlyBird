import { ArrowUpRight, Newspaper } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyState, PageHeader } from '../components/Page'
import { Select } from '../components/Select'
import { LoadError, Waiting } from '../components/Widget'
import { Card } from '../components/ui'
import { cx } from '../lib/cx'
import { sinceLabel } from '../lib/fresh'
import { byDay, fitText, jobsAt, newsMeta, type NewsItem, type NewsKind } from '../lib/news'
import { jobsHref } from '../routes'
import type { PageProps } from './types'

/** One story: who did what, why it matters to someone looking for work, and the source.
 *  `extra` ones show only where the Overview has room for two columns. */
export function NewsRow({ it, now, compact = false, extra = false, fits = null, jobs = null }: { it: NewsItem; now: Date; compact?: boolean; extra?: boolean; fits?: string | null; jobs?: { name: string; count: number } | null }) {
  const title = it.headline ?? it.title
  if (compact)
    return (
      <li className={cx(extra && 'hidden lg:block')}>
        <a href={it.url} target="_blank" rel="noreferrer" className="block px-5 py-2.5 hover:bg-subtle/60 focus-visible:-outline-offset-2">
          <span className="block text-sm leading-snug font-semibold text-ink [overflow-wrap:anywhere]">{title}</span>
          <span className="mt-0.5 line-clamp-2 text-[13px] text-muted">{it.why || it.summary}</span>
        </a>
      </li>
    )
  return (
    <li className="px-5 py-4">
      <h3 className="text-base leading-snug font-semibold text-ink">
        <a href={it.url} target="_blank" rel="noreferrer" title={title === it.title ? undefined : `Original headline: ${it.title}`} className="group inline-flex items-start gap-1 hover:underline">
          <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
          <ArrowUpRight className="mt-1 size-3.5 shrink-0 text-muted group-hover:text-ink" aria-hidden />
        </a>
      </h3>
      {it.why && (
        <p className="mt-1 max-w-3xl text-sm text-ink">
          <span className="font-semibold">For you:</span> {it.why}
          {jobs && (
            <>
              {' '}
              <a href={jobsHref({ hours: 720, query: jobs.name })} className="font-semibold underline underline-offset-2 hover:no-underline">
                See its {jobs.count} open {jobs.count === 1 ? 'job' : 'jobs'}
              </a>
            </>
          )}
        </p>
      )}
      {it.summary && <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-2">{it.summary}</p>}
      <p className="mt-1.5 text-[13px] text-muted">
        {newsMeta(it, now)}
        {it.also?.map((a) => (
          <span key={a.url}>
            {', also '}
            <a href={a.url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">
              {a.source}
            </a>
          </span>
        ))}
        {fits && ` · Fits your profile: ${fits}`}
      </p>
    </li>
  )
}

type View = 'all' | 'jobs' | 'funding' | 'tools'
const VIEWS: { id: View; label: string; kinds?: NewsKind[] }[] = [
  { id: 'all', label: 'Everything' },
  { id: 'jobs', label: 'Hiring and job cuts', kinds: ['hiring', 'layoffs', 'office'] },
  { id: 'funding', label: 'Companies with new money', kinds: ['funding'] },
  { id: 'tools', label: 'AI and tools', kinds: ['launch', 'skills'] },
]

export function News({ news, now, profile, feed }: Pick<PageProps, 'news' | 'now' | 'profile' | 'feed'>) {
  const [view, setView] = useState<View>('all')
  const items = useMemo(() => (news.status === 'ready' ? news.data.items : []), [news])
  const days = useMemo(() => {
    const kinds = VIEWS.find((v) => v.id === view)?.kinds
    return byDay(items.filter((i) => !kinds || (i.kind && kinds.includes(i.kind))), now, profile).map((d) => ({ ...d, items: d.items.map((it) => ({ it, fits: fitText(it, profile), jobs: jobsAt(it, feed) })) }))
  }, [items, view, now, profile, feed])
  const ready = news.status === 'ready'
  return (
    <div className="space-y-6">
      <PageHeader
        title="News"
        sub={`What happened in tech and startups this week, and what it means for your job search.${ready ? (news.sample ? ' Sample data.' : ` Checked ${sinceLabel(news.data.generated_at, now)}.`) : ''}`}
        actions={ready && <Select label="Show" value={view} options={VIEWS} onChange={setView} />}
      />
      {news.status === 'loading' && (
        <Card className="pt-4">
          <Waiting rows={6} label="Loading news" />
        </Card>
      )}
      {news.status === 'error' && (
        <Card className="pt-4">
          <LoadError what="the news" />
        </Card>
      )}
      {ready &&
        days.map((d) => (
          <section key={d.key} aria-label={d.label}>
            <h2 className="mb-2.5 text-lg font-semibold text-ink">{d.label}</h2>
            <Card>
              {d.items.length ? (
                <ol className="divide-y divide-line">
                  {d.items.map((x) => (
                    <NewsRow key={x.it.id} {...x} now={now} />
                  ))}
                </ol>
              ) : (
                <p className={cx('px-5 py-4 text-sm text-muted', days.length === 1 && 'hidden')}>Nothing useful yet today. We look every 3 hours.</p>
              )}
              {!d.items.length && days.length === 1 && (
                <EmptyState icon={<Newspaper className="size-6" />} title="No story here this week">
                  We look every 3 hours.
                </EmptyState>
              )}
            </Card>
          </section>
        ))}
      {ready && (
        <p className="text-[13px] text-muted">
          Headlines are rewritten in plain words from the publisher's own text{items.some((i) => i.summary_by === 'llm') ? ', some with AI' : ''}. Open a story to read the original. Sources: {Object.keys(news.data.fetched).join(', ')}.
        </p>
      )}
    </div>
  )
}
