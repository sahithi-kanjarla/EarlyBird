import { Ban, Users } from 'lucide-react'
import { LEVEL_LABEL, type Competition } from '../lib/competition'
import { cx } from '../lib/cx'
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

/** One line under a job: why it matches and the first gap, or why it was filtered out. */
export function MatchLine({ scored }: { scored: Scored }) {
  const m = scored.match
  if (!m) return null
  if (m.near)
    return (
      <p className="mt-1.5 text-[12.5px] leading-snug text-ink-2">
        Not an exact fit: {m.near}
        {m.reasons.length > 0 && <span className="text-muted"> · {m.reasons.slice(0, 3).join(' · ')}</span>}
      </p>
    )
  if (!m.ok)
    return (
      <p className="mt-1.5 flex items-center gap-1 text-[12.5px] text-muted">
        <Ban className="size-3.5 shrink-0" aria-hidden /> Filtered out: {m.whyNot}
      </p>
    )
  const why = m.reasons.slice(0, 4).join(' · ')
  return (
    <p className="mt-1.5 text-[12.5px] leading-snug text-ink-2">
      {why}
      {m.gaps[0] && <span className="text-muted"> · {m.gaps[0]}</span>}
    </p>
  )
}
