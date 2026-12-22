import { ArrowUpRight, MessageSquare, Newspaper } from 'lucide-react'
import { EmptyState, PageHeader } from '../components/Page'
import { Card } from '../components/ui'
import { sinceLabel } from '../lib/fresh'
import { hostOf, newsMeta, type NewsItem, type NewsState } from '../lib/news'

export function NewsRow({ it, now, compact = false }: { it: NewsItem; now: Date; compact?: boolean }) {
  return (
    <li className="px-4 py-3">
      <a href={it.url} target="_blank" rel="noreferrer" className="group inline-flex items-start gap-1 font-medium text-ink hover:underline">
        <span className={compact ? 'line-clamp-2 text-sm' : 'break-words'}>{it.title}</span>
        <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-muted group-hover:text-ink" aria-hidden />
      </a>
      {!compact && it.summary && <p className="mt-1 text-sm text-ink-2">{it.summary}</p>}
      <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted">
        <span>{newsMeta(it, now)}</span>
        {!compact && hostOf(it.url) && it.source === 'Hacker News' && <span>· {hostOf(it.url)}</span>}
        {!compact && it.discussion && (
          <a href={it.discussion} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">
            <MessageSquare className="size-3" aria-hidden />
            {it.comments ?? 0} comments
          </a>
        )}
      </p>
    </li>
  )
}

export function News({ news, now }: { news: NewsState; now: Date }) {
  if (news.status === 'loading') return <PageHeader title="Tech news" sub="Loading…" />
  if (news.status === 'error') return <PageHeader title="Tech news" sub={`Couldn't load: ${news.message}`} />
  const file = news.data
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={news.sample ? 'Sample data' : `Updated ${sinceLabel(file.generated_at, now)}`}
        title="Tech news"
        sub={`Today's top ${file.items.length} from ${Object.keys(file.fetched).join(', ')}. One line each.`}
      />
      {file.items.length ? (
        <Card>
          <ol className="divide-y divide-line">
            {file.items.map((it) => (
              <NewsRow key={it.id} it={it} now={now} />
            ))}
          </ol>
        </Card>
      ) : (
        <EmptyState icon={<Newspaper className="size-6" />} title="No headlines yet">
          The next run fetches them.
        </EmptyState>
      )}
      <p className="text-xs text-muted">
        Summaries are the publisher's own first line{file.items.some((i) => i.summary_by === 'llm') ? ', or a short AI line using only the headline and that text' : ''}. Open a story to read it in full.
      </p>
    </div>
  )
}
