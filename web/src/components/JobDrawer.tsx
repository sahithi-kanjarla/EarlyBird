import { ArrowUpRight, BadgeCheck, Bookmark, Check, EyeOff, ShieldAlert, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useJobDetails } from '../lib/details'
import { shownTime } from '../lib/fresh'
import { TYPE_LABEL, salaryText, workMode } from '../lib/labels'
import type { CompanyInfo, Job } from '../types'
import { AgeLabel } from './JobRow'
import { Badge, CompanyAvatar, FreshBar } from './ui'
import { cx } from '../lib/cx'

interface Props {
  job: Job | null
  company?: CompanyInfo
  now: Date
  saved: boolean
  onSave: () => void
  onHide?: () => void
  onClose: () => void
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
export function JobDrawer({ job, company, now, saved, onSave, onHide, onClose }: Props) {
  const details = useJobDetails(job)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!job) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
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
      <div className="animate-fade absolute inset-0 bg-brand/30 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${job.title} at ${name}`}
        className="animate-drawer-right absolute inset-y-0 right-0 flex w-full max-w-[520px] flex-col bg-surface shadow-pop"
      >
        <header className="flex items-start gap-4 border-b border-line px-6 py-5">
          <CompanyAvatar id={job.company_id} name={name} size="lg" />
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

          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 rounded-xl border border-line p-4">
            <Fact label="Location">{job.locations.join(' · ') || 'Not stated'}</Fact>
            <Fact label="Posted">
              {posted ? posted.toLocaleString('en', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'Date unknown'}
            </Fact>
            <Fact label="Team">{job.department ?? 'Not stated'}</Fact>
            <Fact label="Pay">{salary ?? 'Not stated'}</Fact>
          </dl>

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
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand text-sm font-semibold text-white hover:bg-[#3d2fc4]"
          >
            Apply now <ArrowUpRight className="size-4" aria-hidden />
          </a>
          <button
            type="button"
            onClick={onSave}
            aria-pressed={saved}
            className={cx(
              'inline-flex h-10 items-center gap-1.5 rounded-lg border px-3.5 text-sm font-medium',
              saved ? 'border-brand/30 bg-brand-soft text-brand' : 'border-line text-ink hover:bg-subtle',
            )}
          >
            <Bookmark className={cx('size-4', saved && 'fill-brand')} aria-hidden /> {saved ? 'Saved' : 'Save'}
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
    </div>
  )
}
