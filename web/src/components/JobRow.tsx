import { ArrowUpRight, BadgeCheck, Bookmark } from 'lucide-react'
import { cx } from '../lib/cx'
import { ageLabel, hoursAgo } from '../lib/fresh'
import { placeText, salaryText, TYPE_LABEL, workMode } from '../lib/labels'
import type { Reason } from '../lib/notForMe'
import type { Scored } from '../lib/rank'
import type { CompanyInfo, Job } from '../types'
import { CompanyLogo } from './CompanyLogo'
import { CompBadge, MatchLine, MatchPill } from './MatchInfo'
import { NotForMe } from './NotForMe'
import { Badge } from './ui'

export interface JobActions {
  saved: boolean
  onSave: () => void
  onHide?: (reason: Reason | null) => void
  onOpen: () => void
}

/** The box that picks a job for the Apply Helper. */
export interface Tick {
  on: boolean
  disabled: boolean
  toggle: () => void
}

export function AgeLabel({ job, now }: { job: Job; now: Date }) {
  const recent = (hoursAgo(job, now) ?? 99) < 3
  return <span className={cx('whitespace-nowrap tabular-nums', recent ? 'font-semibold text-ink' : 'text-muted')}>{ageLabel(job, now)}</span>
}

/** One job. The whole row opens its details. `brief` is the short form on the Overview. */
export function JobRow({ job, company, now, saved, onSave, onHide, onOpen, scored, tick, brief = false }: { job: Job; company?: CompanyInfo; now: Date; scored?: Scored; brief?: boolean; tick?: Tick | null } & JobActions) {
  const name = company?.name ?? job.company_id
  const type = job.type === 'full_time' ? null : TYPE_LABEL[job.type] // most are full-time: only the others say so
  const mode = workMode(job)
  const salary = salaryText(job)
  const place = brief && job.remote === 'remote' ? 'Remote' : placeText(job, brief ? 1 : 2)
  const low = scored?.comp.level === 'low'
  const badges = !!(type || mode || salary || scored?.match?.score || low)

  return (
    <li className="group relative flex gap-3 border-t border-line px-5 py-3.5 transition-colors first:border-t-0 hover:bg-subtle/60 sm:gap-4">
      {tick !== undefined &&
        (tick ? (
          <label className="relative z-10 -my-1 -ml-3 grid w-10 shrink-0 cursor-pointer place-items-start justify-center pt-4 sm:-mr-2">
            <input type="checkbox" checked={tick.on} disabled={tick.disabled} onChange={tick.toggle} aria-label={`Pick ${job.title} at ${name} to fill`} className="size-5 accent-[#0a0a0a]" />
          </label>
        ) : (
          <span className="-ml-3 w-10 shrink-0 sm:-mr-2" aria-hidden />
        ))}
      <CompanyLogo id={job.company_id} name={name} size="md" />
      <div className="min-w-0 flex-1">
        <h3 className="text-[15px] leading-snug font-semibold text-ink">
          <button type="button" onClick={onOpen} className="text-left [overflow-wrap:anywhere] after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ink">
            {job.title}
          </button>
        </h3>
        <p className="mt-0.5 text-[13px] text-muted [overflow-wrap:anywhere]">
          <span className="font-medium text-ink-2">{name}</span>
          {job.verified && (
            <span title="From the company's own careers page" className="relative z-10 ml-1 inline-block align-[-3px] text-ink">
              <BadgeCheck className="size-4" aria-label="From the company's own careers page" />
            </span>
          )}
          {place && ` · ${place}`}
          {' · '}
          <AgeLabel job={job} now={now} />
          {brief && scored?.match && <span className="font-semibold text-ink-2 min-[400px]:hidden"> · {scored.match.score}% match</span>}
        </p>
        {scored && <MatchLine scored={scored} brief={brief} />}
        {badges && !brief && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {!!scored?.match?.score && <MatchPill match={scored.match} />}
            {type && <Badge>{type}</Badge>}
            {mode && <Badge>{mode}</Badge>}
            {salary && <Badge>{salary}</Badge>}
            {low && <CompBadge comp={scored!.comp} />}
          </div>
        )}
        {!brief && (
          <div className="mt-3 sm:hidden">
            <RowActions job={job} name={name} saved={saved} onSave={onSave} onHide={onHide} />
          </div>
        )}
      </div>
      {brief ? (
        <div className="-mt-1.5 flex shrink-0 items-center gap-1.5">
          {scored?.match && (
            <span className="hidden min-[400px]:block">
              <MatchPill match={scored.match} />
            </span>
          )}
          <SaveButton saved={saved} onSave={onSave} title={job.title} />
        </div>
      ) : (
        <div className="hidden shrink-0 items-start sm:flex">
          <RowActions job={job} name={name} saved={saved} onSave={onSave} onHide={onHide} />
        </div>
      )}
    </li>
  )
}

const ICON = 'relative z-10 grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-surface hover:text-ink hover:ring-1 hover:ring-line-strong'

function SaveButton({ saved, onSave, title }: { saved: boolean; onSave: () => void; title: string }) {
  return (
    <button type="button" onClick={onSave} aria-pressed={saved} aria-label={`Save ${title}`} title={saved ? 'Saved. Press to remove' : 'Save for later'} className={ICON}>
      <Bookmark className={cx('size-[18px]', saved && 'fill-ink text-ink')} />
    </button>
  )
}

function RowActions({ job, name, saved, onSave, onHide }: { job: Job; name: string } & Pick<JobActions, 'saved' | 'onSave' | 'onHide'>) {
  return (
    <div className="flex items-center gap-1">
      <a
        href={job.apply_url}
        target="_blank"
        rel="noreferrer"
        aria-label={`Apply for ${job.title} at ${name} (opens in a new tab)`}
        className="relative z-10 mr-auto inline-flex h-9 items-center gap-1 rounded-lg border border-line-strong bg-surface px-3.5 text-[13px] font-semibold text-ink transition-colors hover:border-ink hover:bg-ink hover:text-white sm:order-last sm:mr-0 sm:ml-1"
      >
        Apply <ArrowUpRight className="size-3.5" aria-hidden />
      </a>
      <SaveButton saved={saved} onSave={onSave} title={job.title} />
      {onHide && <NotForMe job={job} name={name} onPick={onHide} className={ICON} />}
    </div>
  )
}
