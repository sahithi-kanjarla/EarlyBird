import { Ban, Users } from 'lucide-react'
import { LEVEL_LABEL, type Competition } from '../lib/competition'
import { cx } from '../lib/cx'
import { whyWords } from '../lib/labels'
import type { Match } from '../lib/match'
import type { Scored } from '../lib/rank'

export function MatchPill({ match }: { match: Match }) {
  const strong = match.ok && match.score >= 70
  return (
    <span
      title={`Match score ${match.score} of 100`}
      className={cx(
        'inline-flex h-[22px] items-center rounded-md px-2 text-xs font-semibold whitespace-nowrap tabular-nums',
        !match.ok ? 'border border-dashed border-line-strong text-faint' : strong ? 'bg-ink text-white' : 'bg-subtle text-ink',
      )}
    >
      {match.score}% match
    </span>
  )
}

export function CompBadge({ comp }: { comp: Competition }) {
  return (
    <span
      title={comp.reasons.join(' · ')}
      className={cx(
        'inline-flex h-[22px] items-center gap-1 rounded-md px-2 text-xs font-medium whitespace-nowrap',
        comp.level === 'low' ? 'border border-ink text-ink' : comp.level === 'medium' ? 'border border-line text-ink-2' : 'border border-line text-muted',
      )}
    >
      <Users className="size-3" aria-hidden /> {LEVEL_LABEL[comp.level]}
    </span>
  )
}

/** One line under a job: why it fits and what else it asks for, or why it was left out. */
export function MatchLine({ scored, brief = false }: { scored: Scored; brief?: boolean }) {
  const m = scored.match
  if (!m) return null
  const { good, also } = whyWords(m)
  if (m.near) return <p className="mt-1 text-[13px] leading-snug text-ink-2">Not an exact fit: {m.near}</p>
  if (!m.ok)
    return (
      <p className="mt-1 flex items-center gap-1 text-[13px] text-muted">
        <Ban className="size-3.5 shrink-0" aria-hidden /> Left out: {m.whyNot}
      </p>
    )
  if (!good.length && (brief || !also)) return null
  return (
    <p className={cx('mt-1 text-[13px] leading-snug text-ink-2', brief && 'truncate')}>
      {good.slice(0, brief ? 2 : 3).join(' · ')}
      {!brief && also && <span className="text-muted">{good.length ? ' · ' : ''}{also}</span>}
    </p>
  )
}
