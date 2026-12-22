import { CompanyLogo } from './CompanyLogo'
import { ArrowUpRight, BadgeCheck, Bookmark, Check, EyeOff, ShieldAlert, TriangleAlert, Wand2, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useJobDetails } from '../lib/details'
import { shownTime } from '../lib/fresh'
import { TYPE_LABEL, salaryText, workMode } from '../lib/labels'
import type { CompanyInfo, Job } from '../types'
import { LEVEL_LABEL } from '../lib/competition'
import { canonSkill } from '../lib/match'
import type { Scored } from '../lib/rank'
import { AgeLabel } from './JobRow'
import { CompBadge, MatchPill } from './MatchInfo'
import { TailorPanel } from './TailorPanel'
import { Badge, FreshBar } from './ui'
import { cx } from '../lib/cx'

interface Props {
  job: Job | null
  company?: CompanyInfo
  now: Date
  saved: boolean
  onSave: () => void
  onHide?: () => void
  onClose: () => void
  scored?: Scored
  skills?: string[] // from the profile
}

const TYPE_TEXT = { product: 'Product company', service: 'Service company', unknown: 'Product or service: not known yet' }

/** Why this job ranks where it does, and how crowded it probably is. */
function Fit({ scored, company }: { scored: Scored; company?: CompanyInfo }) {
  const m = scored.match
  return (
    <div className="mt-5 space-y-3 rounded-xl border border-line p-4">
      {m ? (
        <div>
          <div className="flex items-center gap-2">
            <MatchPill match={m} />
            <span className="text-sm font-semibold text-ink">{m.ok ? 'Why it matches' : `Filtered out: ${m.whyNot}`}</span>
          </div>
          {m.reasons.length > 0 && <p className="mt-1.5 text-sm text-ink-2">{m.reasons.join(' · ')}</p>}
          {m.gaps.length > 0 && <p className="mt-1 text-sm text-muted">{m.gaps.join(' · ')}</p>}
        </div>
      ) : (
        <p className="text-sm text-muted">
          <a href="#/profile" className="font-semibold text-ink underline">Set up your profile</a> to see how well this fits.
        </p>
      )}
      <div>
        <div className="flex items-center gap-2">
          <CompBadge comp={scored.comp} />
          <span className="sr-only">{LEVEL_LABEL[scored.comp.level]}</span>
        </div>
        <p className="mt-1.5 text-sm text-ink-2">{scored.comp.reasons.join(' · ') || 'Nothing unusual.'}</p>
        <p className="mt-1 text-xs text-muted">An estimate from what we can see. We don't know how many people applied.</p>
      </div>
      {company?.type && (
        <p className="text-sm text-ink-2">
          <span className="font-semibold text-ink">{TYPE_TEXT[company.type]}</span>
          {company.type !== 'unknown' && company.type_reason && <span className="text-muted"> · {company.type_reason}</span>}
        </p>
      )}
    </div>
  )
}

/** Every skill the job names, split into yours and the ones to learn or address. */
function Skills({ job, mine }: { job: Job; mine?: string[] }) {
  const named = [...new Set(job.skills ?? [])]
  if (!named.length) return null
  const have = new Set((mine ?? []).map((s) => canonSkill(s)))
  return (
    <section className="mt-6">
      <h3 className="text-sm font-semibold text-ink">
        Skills it names {!!mine?.length && <span className="font-normal text-muted">· you have {named.filter((s) => have.has(s)).length} of {named.length}</span>}
      </h3>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {named.map((s) => (
          <li key={s}>
            <Badge tone={have.has(s) ? 'plain' : 'outline'}>
              {have.has(s) && <Check className="size-3.5" aria-label="You have" />}
              {s}
            </Badge>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-ink">{children}</dd>
    </div>
  )
}

/** Full details of one job in a panel that slides in from the right. */
export function JobDrawer({ job, company, now, saved, onSave, onHide, onClose, scored, skills }: Props) {
  const details = useJobDetails(job)
  const closeRef = useRef<HTMLButtonElement>(null)
  const [tailoring, setTailoring] = useState(false)

  useEffect(() => {
    if (!job) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('[aria-label="Tailor resume"]') && onClose()
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [job, onClose])

  if (!job) return null
  const name = company?.name ?? job.company_id
  const posted = shownTime(job)
  const salary = salaryText(job)

  return (
    <div className="fixed inset-0 z-50">
      <div className="animate-fade absolute inset-0 bg-ink/25 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${job.title} at ${name}`}
        className="animate-drawer-right absolute inset-y-0 right-0 flex w-full max-w-[520px] flex-col bg-surface shadow-pop"
      >
        <header className="flex items-start gap-4 border-b border-line px-6 py-5">
          <CompanyLogo id={job.company_id} name={name} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-ink-2">{name}</p>
            <h2 className="mt-0.5 text-xl leading-snug font-semibold tracking-[-0.01em] text-ink">{job.title}</h2>
            <div className="mt-2 flex items-center gap-2">
              <AgeLabel job={job} now={now} />
              <FreshBar job={job} now={now} />
            </div>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="-m-1 grid size-9 place-items-center rounded-lg text-muted hover:bg-subtle hover:text-ink">
            <X className="size-5" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="flex flex-wrap gap-1.5">
            {TYPE_LABEL[job.type] && <Badge>{TYPE_LABEL[job.type]}</Badge>}
            {workMode(job) && <Badge>{workMode(job)}</Badge>}
            {job.verified ? (
              <Badge tone="leaf">
                <BadgeCheck className="size-3.5" aria-hidden /> Verified
              </Badge>
            ) : (
              <Badge tone="outline">
                <ShieldAlert className="size-3.5" aria-hidden /> Not verified yet
              </Badge>
            )}
          </div>

          {scored && <Fit scored={scored} company={company} />}

          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 rounded-xl border border-line p-4">
            <Fact label="Location">{job.locations.join(' · ') || 'Not stated'}</Fact>
            <Fact label="Posted">
              {posted ? posted.toLocaleString('en', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'Date unknown'}
            </Fact>
            <Fact label="Team">{job.department ?? 'Not stated'}</Fact>
            <Fact label="Pay">{salary ?? 'Not stated'}</Fact>
          </dl>

          <Skills job={job} mine={skills} />

          <h3 className="mt-6 text-sm font-semibold text-ink">About the role</h3>
          {details.status === 'ready' ? (
            details.details.description ? (
              <p className="mt-2 text-[14.5px] leading-relaxed whitespace-pre-line text-ink-2">{details.details.description}</p>
            ) : (
              <p className="mt-2 text-sm text-muted">No description saved for this job. Open the posting to read it.</p>
            )
          ) : details.status === 'error' ? (
            <p className="mt-2 text-sm text-muted">Couldn't load the description. Open the posting to read it.</p>
          ) : (
            <div className="mt-3 space-y-2" aria-label="Loading description">
              {[92, 100, 84, 70].map((w) => (
                <div key={w} className="h-3 animate-pulse rounded bg-subtle" style={{ width: `${w}%` }} />
              ))}
            </div>
          )}

          {details.status === 'ready' && (details.details.verify_reasons?.length ?? 0) > 0 && (
            <>
              <h3 className="mt-6 text-sm font-semibold text-ink">Why you can trust it</h3>
              <ul className="mt-2 space-y-1.5">
                {details.details.verify_reasons!.map((r) => {
                  const warn = r.startsWith('Warning') || r.includes('not yet') || r.includes('unexpected')
                  return (
                    <li key={r} className={cx('flex items-start gap-2 text-sm', warn ? 'text-fresh-ink' : 'text-ink-2')}>
                      {warn ? <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> : <Check className="mt-0.5 size-4 shrink-0 text-leaf" aria-hidden />}
                      {r}
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </div>

        <footer className="flex items-center gap-2 border-t border-line px-6 py-4">
          <a
            href={job.apply_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand text-sm font-semibold text-white hover:bg-[#27272a]"
          >
            Apply now <ArrowUpRight className="size-4" aria-hidden />
          </a>
          <button
            type="button"
            onClick={() => setTailoring(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-line px-3.5 text-sm font-medium text-ink hover:bg-subtle"
          >
            <Wand2 className="size-4" aria-hidden /> Tailor
          </button>
          <button
            type="button"
            onClick={onSave}
            aria-pressed={saved}
            className={cx(
              'inline-flex h-10 items-center gap-1.5 rounded-lg border px-3.5 text-sm font-medium',
              saved ? 'border-line-strong bg-subtle text-ink' : 'border-line text-ink hover:bg-subtle',
            )}
          >
            <Bookmark className={cx('size-4', saved && 'fill-ink')} aria-hidden /> {saved ? 'Saved' : 'Save'}
          </button>
          {onHide && (
            <button
              type="button"
              onClick={() => {
                onHide()
                onClose()
              }}
              aria-label="Hide job"
              title="Hide"
              className="grid size-10 place-items-center rounded-lg border border-line text-muted hover:bg-subtle hover:text-ink"
            >
              <EyeOff className="size-4" />
            </button>
          )}
        </footer>
      </aside>
      {tailoring && (
        <TailorPanel job={job} company={name} description={details.status === 'ready' ? (details.details.description ?? '') : ''} onClose={() => setTailoring(false)} />
      )}
    </div>
  )
}
