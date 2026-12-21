import { BadgeCheck, Bookmark, BookmarkCheck, ChevronDown, EyeOff, ExternalLink, ShieldAlert } from 'lucide-react'
import { useState } from 'react'
import { useJobDetails } from '../lib/details'
import { ageLabel, hoursAgo } from '../lib/fresh'
import type { CompanyInfo, Job } from '../types'

const TYPE_LABEL: Record<Job['type'], string | null> = {
  full_time: 'Full-time',
  internship: 'Internship',
  new_grad: 'New grad',
  contract: 'Contract',
  unknown: null,
}
const REMOTE_LABEL: Record<Job['remote'], string | null> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'On-site',
  unknown: null,
}
const SCOPE_LABEL: Record<Job['remote_scope'], string | null> = {
  global: 'worldwide',
  india: 'India',
  us_only: 'US only',
  unknown: null,
}

/** How much of the 48-hour freshness window is left: a sunrise bar that shrinks as the job ages. */
function Daylight({ job, now }: { job: Job; now: Date }) {
  const h = hoursAgo(job, now)
  const left = h === null ? 0 : Math.max(0, 1 - h / 48)
  return (
    <div className="h-1 w-16 overflow-hidden rounded-full bg-mist" aria-hidden>
      <div className="h-full rounded-full bg-dawn" style={{ width: `${Math.round(left * 100)}%` }} />
    </div>
  )
}

function Tag({ children, tone = 'plain' }: { children: React.ReactNode; tone?: 'plain' | 'leaf' | 'dawn' }) {
  const tones = {
    plain: 'bg-haze text-slate',
    leaf: 'bg-leaf-soft text-leaf',
    dawn: 'bg-dawn-soft text-dawn-ink',
  }
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${tones[tone]}`}>{children}</span>
}

function salaryText(job: Job): string | null {
  const s = job.salary
  if (!s) return null
  if (s.text) return s.text
  if (s.min && s.max) return `${s.currency ?? ''} ${s.min.toLocaleString()} - ${s.max.toLocaleString()}`.trim()
  return null
}

interface Props {
  job: Job
  company?: CompanyInfo
  now: Date
  saved: boolean
  onSave: () => void
  onHide?: () => void
}

export function JobRow({ job, company, now, saved, onSave, onHide }: Props) {
  const [open, setOpen] = useState(false)
  const details = useJobDetails(job, open)
  const age = ageLabel(job, now)
  const recent = (hoursAgo(job, now) ?? 99) < 3
  const where = job.locations.slice(0, 3).join(' / ') + (job.locations.length > 3 ? ` +${job.locations.length - 3}` : '')
  const remote = REMOTE_LABEL[job.remote]
  const scope = SCOPE_LABEL[job.remote_scope]
  const salary = salaryText(job)

  return (
    <li className="border-b border-mist last:border-b-0">
      <div className="flex flex-col gap-3 py-4 sm:flex-row sm:gap-4">
        <div className="min-w-0 flex-1">
          <button
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="group flex w-full items-start gap-1 text-left"
          >
            <span className="font-display text-[17px] leading-snug font-medium group-hover:text-sky">{job.title}</span>
            <ChevronDown className={`mt-1 size-4 shrink-0 text-slate transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          <p className="mt-0.5 text-[15px] text-slate">
            <span className="text-ink">{company?.name ?? job.company_id}</span>
            {where && <span> in {where}</span>}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {TYPE_LABEL[job.type] && job.type !== 'full_time' && <Tag tone="dawn">{TYPE_LABEL[job.type]}</Tag>}
            {TYPE_LABEL[job.type] && job.type === 'full_time' && <Tag>{TYPE_LABEL[job.type]}</Tag>}
            {remote && <Tag>{scope && job.remote === 'remote' ? `${remote}, ${scope}` : remote}</Tag>}
            {salary && <Tag>{salary}</Tag>}
            {job.verified ? (
              <Tag tone="leaf">
                <BadgeCheck className="size-3.5" aria-hidden /> Verified
              </Tag>
            ) : (
              <Tag>
                <ShieldAlert className="size-3.5" aria-hidden /> Not verified yet
              </Tag>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-2 sm:flex-col sm:items-end sm:justify-start">
          <div className="flex items-center gap-2 sm:flex-col sm:items-end">
            <span className={`text-sm ${recent ? 'font-bold text-dawn-ink' : 'text-slate'}`}>{age}</span>
            <Daylight job={job} now={now} />
          </div>
          <div className="flex items-center gap-1 sm:mt-1">
            <button
              onClick={onSave}
              aria-label={saved ? 'Remove from saved' : 'Save job'}
              aria-pressed={saved}
              className="rounded-md p-1.5 text-slate hover:bg-haze hover:text-ink"
            >
              {saved ? <BookmarkCheck className="size-[18px] text-sky" /> : <Bookmark className="size-[18px]" />}
            </button>
            {onHide && (
              <button onClick={onHide} aria-label="Hide job" className="rounded-md p-1.5 text-slate hover:bg-haze hover:text-ink">
                <EyeOff className="size-[18px]" />
              </button>
            )}
            <a
              href={job.apply_url}
              target="_blank"
              rel="noreferrer"
              className="ml-1 inline-flex items-center gap-1 rounded-lg bg-ink px-3 py-1.5 text-sm font-bold text-white hover:bg-ink/85"
            >
              Apply <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </div>
        </div>
      </div>
      {open && (
        <div className="mb-4 rounded-xl bg-haze/70 p-4 text-[15px] leading-relaxed">
          {details.status === 'ready' ? (
            <>
              {details.details.description ? (
                <p className="max-w-[72ch] whitespace-pre-line text-ink/90">{details.details.description}</p>
              ) : (
                <p className="text-slate">No description saved for this job. Open the posting to read it.</p>
              )}
              <h3 className="mt-4 font-display text-sm font-medium">Why you can trust it</h3>
              <ul className="mt-1 space-y-0.5 text-sm text-slate">
                {(details.details.verify_reasons ?? []).map((r) => (
                  <li key={r} className={r.startsWith('Warning') ? 'text-dawn-ink' : ''}>
                    {r}
                  </li>
                ))}
              </ul>
            </>
          ) : details.status === 'error' ? (
            <p className="text-slate">Couldn't load the details. Open the posting to read it.</p>
          ) : (
            <p className="text-slate">Loading details...</p>
          )}
          {job.department && <p className="mt-3 text-sm text-slate">Team: {job.department}</p>}
        </div>
      )}
    </li>
  )
}
