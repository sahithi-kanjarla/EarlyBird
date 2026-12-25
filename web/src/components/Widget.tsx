import { ArrowRight, Clock, RotateCcw } from 'lucide-react'
import type { ReactNode } from 'react'
import { cx } from '../lib/cx'
import { sinceLabel, STALE_HOURS } from '../lib/fresh'

/** One box on the Overview: a title, one kind of thing, and one link to see more of it. */
export function Widget({ title, sub, href, more, className, children }: { title: string; sub?: ReactNode; href?: string; more?: string; className?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className={cx('flex min-w-0 flex-col rounded-xl border border-line bg-surface shadow-card', className)}>
      <header className="px-5 pt-4 pb-3">
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        {sub && <p className="mt-0.5 text-[13px] text-muted">{sub}</p>}
      </header>
      <div className="flex-1">{children}</div>
      {href && (
        <a href={href} className="mt-1 flex min-h-11 items-center justify-between gap-2 rounded-b-xl border-t border-line px-5 py-2.5 text-[13px] font-semibold text-ink hover:bg-subtle focus-visible:-outline-offset-2">
          {more ?? 'See all'} <ArrowRight className="size-4 shrink-0" aria-hidden />
        </a>
      )}
    </section>
  )
}

/** Inside a widget: nothing to show, and what to do about it. */
export function Quiet({ children }: { children: ReactNode }) {
  return <div className="px-5 pt-1 pb-4 text-sm text-muted">{children}</div>
}

/** Inside a widget: grey lines while its file loads. */
export function Waiting({ rows = 4, label }: { rows?: number; label: string }) {
  return (
    <div className="space-y-4 px-5 pt-1 pb-5" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="animate-pulse space-y-2">
          <div className="h-3.5 w-4/5 rounded bg-subtle" />
          <div className="h-3 w-1/2 rounded bg-subtle" />
        </div>
      ))}
    </div>
  )
}

/** Something did not load. The rest of the page still works. */
export function LoadError({ what }: { what: string }) {
  return (
    <div className="px-5 pt-1 pb-5 text-sm text-ink-2" role="alert">
      <p>We couldn't load {what}. Check your internet connection and try again.</p>
      <button type="button" onClick={() => window.location.reload()} className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-semibold text-ink hover:bg-subtle">
        <RotateCcw className="size-4" aria-hidden /> Try again
      </button>
    </div>
  )
}

/** Said out loud when the jobs have not been checked for a while. */
export function OldData({ at, now }: { at: string; now: Date }) {
  if (!at || !(now.getTime() - new Date(at).getTime() > STALE_HOURS * 3_600_000)) return null
  return (
    <p role="status" className="flex items-start gap-2 rounded-xl border border-line-strong bg-surface px-4 py-3 text-sm text-ink-2">
      <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        <span className="font-semibold text-ink">These jobs were last checked {sinceLabel(at, now)}.</span> Newer ones may be missing, and some may have closed.
      </span>
    </p>
  )
}
