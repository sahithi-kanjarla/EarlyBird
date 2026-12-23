import { CompanyLogo } from './CompanyLogo'
import { BadgeCheck, Bookmark, ArrowUpRight } from 'lucide-react'
import { ageLabel, hoursAgo } from '../lib/fresh'
import { TYPE_LABEL, placeText, salaryText, workMode } from '../lib/labels'
import type { CompanyInfo, Job } from '../types'
import type { Reason } from '../lib/notForMe'
import type { Scored } from '../lib/rank'
import { CompBadge, MatchLine, MatchPill } from './MatchInfo'
import { Badge, FreshBar } from './ui'
import { NotForMe } from './NotForMe'
import { cx } from '../lib/cx'

export interface JobActions {
  saved: boolean
  onSave: () => void
  onHide?: (reason: Reason | null) => void
  onOpen: () => void
}

export function AgeLabel({ job, now }: { job: Job; now: Date }) {
  const recent = (hoursAgo(job, now) ?? 99) < 3
  return (
    <span className={cx('text-[13px] whitespace-nowrap tabular-nums', recent ? 'font-semibold text-fresh-ink' : 'text-muted')}>
      {ageLabel(job, now)}
    </span>
  )
}

export function JobRow({ job, company, now, saved, onSave, onHide, onOpen, scored }: { job: Job; company?: CompanyInfo; now: Date; scored?: Scored } & JobActions) {
  const name = company?.name ?? job.company_id
  const type = TYPE_LABEL[job.type]
  const mode = workMode(job)
  const salary = salaryText(job)

  return (
    <li className="group relative flex gap-3 border-t sm:gap-4 border-line px-5 py-4 transition-colors first:border-t-0 hover:bg-subtle/60">
      <CompanyLogo id={job.company_id} name={name} size="md" />
      <div className="min-w-0 flex-1">
        <h3 className="text-[15px] leading-snug font-semibold text-ink">
          <button type="button" onClick={onOpen} className="text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">
            {job.title}
          </button>
        </h3>
        <p className="mt-0.5 flex min-w-0 items-center gap-1 text-[13px] text-muted">
          <span className="truncate font-medium text-ink-2">{name}</span>
          {job.verified && (
            <span title="Verified: from the company's own careers page" className="relative z-10 shrink-0 text-leaf">
              <BadgeCheck className="size-4" aria-label="Verified" />
            </span>
          )}
          {job.locations.length > 0 && <span className="truncate">· {placeText(job)}</span>}
        </p>
        {company?.facts?.about && <p className="mt-0.5 line-clamp-1 text-[13px] text-muted">{company.facts.about.text}</p>}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {scored?.match && <MatchPill match={scored.match} />}
          {type && <Badge tone={job.type === 'full_time' ? 'plain' : 'outline'}>{type}</Badge>}
          {mode && <Badge>{mode}</Badge>}
          {salary && <Badge>{salary}</Badge>}
          {scored && <CompBadge comp={scored.comp} />}
        </div>
        {scored && <MatchLine scored={scored} />}
        {/* Phone: age and actions under the details. */}
        <div className="mt-3 flex items-center justify-between gap-3 sm:hidden">
          <div className="flex items-center gap-2">
            <AgeLabel job={job} now={now} />
            <div className="hidden min-[430px]:block">
              <FreshBar job={job} now={now} className="w-12" />
            </div>
          </div>
          <RowActions job={job} name={name} saved={saved} onSave={onSave} onHide={onHide} />
        </div>
      </div>
      <div className="hidden shrink-0 flex-col items-end justify-between gap-3 sm:flex">
        <div className="flex flex-col items-end gap-1.5">
          <AgeLabel job={job} now={now} />
          <FreshBar job={job} now={now} />
        </div>
        <RowActions job={job} name={name} saved={saved} onSave={onSave} onHide={onHide} />
      </div>
    </li>
  )
}

function RowActions({ job, name, saved, onSave, onHide }: { job: Job; name: string } & Pick<JobActions, 'saved' | 'onSave' | 'onHide'>) {
  const icon = 'relative z-10 grid size-8 place-items-center rounded-lg text-faint transition-colors hover:bg-surface hover:text-ink hover:ring-1 hover:ring-line'
  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={onSave} aria-pressed={saved} aria-label={saved ? 'Remove from saved' : 'Save job'} title={saved ? 'Saved' : 'Save'} className={icon}>
        <Bookmark className={cx('size-[17px]', saved && 'fill-brand text-brand')} />
      </button>
      {onHide && (
        <NotForMe job={job} name={name} onPick={onHide} className={icon} />
      )}
      <a
        href={job.apply_url}
        target="_blank"
        rel="noreferrer"
        className="relative z-10 ml-1 inline-flex h-8 items-center gap-1 rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-semibold text-ink transition-colors hover:border-ink hover:bg-ink hover:text-white"
      >
        Apply <ArrowUpRight className="size-3.5" aria-hidden />
      </a>
    </div>
  )
}
