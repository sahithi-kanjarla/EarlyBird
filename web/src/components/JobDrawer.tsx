import { CompanyLogo } from './CompanyLogo'
import { ArrowUpRight, BadgeCheck, Bookmark, Check, Minus, ShieldAlert, TriangleAlert, Wand2, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useJobDetails } from '../lib/details'
import { shownTime } from '../lib/fresh'
import { placeText, salaryText, TYPE_LABEL, whyWords, workMode } from '../lib/labels'
import { useDialog } from '../lib/useDialog'
import type { CompanyInfo, Job } from '../types'
import { LEVEL_LABEL } from '../lib/competition'
import { canonSkill } from '../lib/match'
import type { Reason } from '../lib/notForMe'
import type { Scored } from '../lib/rank'
import { AgeLabel } from './JobRow'
import { MatchPill } from './MatchInfo'
import { TailorPanel } from './TailorPanel'
import { Badge } from './ui'
import { CompanyFacts } from './CompanyFacts'
import { NotForMe } from './NotForMe'
import { cx } from '../lib/cx'

interface Props {
  job: Job | null
  company?: CompanyInfo
  now: Date
  saved: boolean
  onSave: () => void
  onHide?: (reason: Reason | null) => void
  onClose: () => void
  scored?: Scored
  skills?: string[] // from the profile
}

/** Why this job fits or not, which of its skills the reader has, and how crowded it may be. */
function Fit({ job, scored, mine }: { job: Job; scored: Scored; mine?: string[] }) {
  const m = scored.match
  const have = new Set((mine ?? []).map((s) => canonSkill(s)))
  const named = [...new Set(job.skills ?? [])]
  const good = m ? whyWords(m).good.filter((r) => !r.startsWith('Your skills')) : []
  const gaps = m?.gaps.filter((g) => !g.startsWith('gap: ')) ?? []
  const comp = scored.comp
  return (
    <section className="mt-5 space-y-3.5 rounded-xl border border-line p-4">
      {m ? (
        <div>
          <div className="flex items-center gap-2">
            {m.score > 0 && <MatchPill match={m} />}
            <h3 className="text-sm font-semibold text-ink">{m.near ? `Almost a fit: ${m.near}` : m.ok ? 'How it fits you' : `Not in your list: ${m.whyNot}`}</h3>
          </div>
          {[...good, ...gaps].length > 0 && (
            <ul className="mt-2 space-y-1 text-sm text-ink-2">
              {good.map((r) => (
                <li key={r} className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-ink" aria-label="Good" /> {capital(r)}
                </li>
              ))}
              {gaps.map((g) => (
                <li key={g} className="flex items-start gap-2 text-muted">
                  <Minus className="mt-0.5 size-4 shrink-0" aria-label="Check" /> {capital(g)}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted">
          <a href="#/profile" className="font-semibold text-ink underline">Fill in your profile</a> to see how well this fits you.
        </p>
      )}
      {named.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-ink">
            Skills it asks for {!!mine?.length && <span className="font-normal text-muted">(you have {named.filter((s) => have.has(s)).length} of {named.length})</span>}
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
        </div>
      )}
      <p className="text-[13px] text-muted" title={comp.reasons.join(' · ')}>
        <span className="font-semibold text-ink-2">{LEVEL_LABEL[comp.level]}</span>, our guess{comp.reasons[0] ? `: ${comp.reasons.slice(0, 2).join(', ')}` : ''}. We can't see how many people applied.
      </p>
    </section>
  )
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1)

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
  const box = useRef<HTMLElement>(null)
  useDialog(box, !!job)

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
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={`${job.title} at ${name}`}
        className="animate-drawer-right absolute inset-y-0 right-0 flex w-full max-w-[520px] flex-col bg-surface shadow-pop"
      >
        <header className="flex items-start gap-4 border-b border-line px-5 py-5 sm:px-6">
          <CompanyLogo id={job.company_id} name={name} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-ink-2">{name}</p>
            <h2 className="mt-0.5 text-xl leading-snug font-semibold tracking-[-0.01em] text-ink">{job.title}</h2>
            <p className="mt-1 text-sm text-muted">
              {placeText(job, 3) && <>{placeText(job, 3)} · </>}
              <AgeLabel job={job} now={now} />
            </p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="-m-1 grid size-9 place-items-center rounded-lg text-muted hover:bg-subtle hover:text-ink">
            <X className="size-5" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
            <Fact label="Kind of job">{[TYPE_LABEL[job.type], workMode(job)].filter(Boolean).join(', ') || 'Not stated'}</Fact>
            <Fact label="Pay">{salary ?? 'Not stated'}</Fact>
            <Fact label="Posted">{posted ? posted.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' }) : 'No date given'}</Fact>
            <Fact label="Team">{job.department ?? 'Not stated'}</Fact>
          </dl>
          <p className="mt-4 flex items-start gap-2 text-[13px] text-ink-2">
            {job.verified ? <BadgeCheck className="size-4 shrink-0" aria-hidden /> : <ShieldAlert className="size-4 shrink-0" aria-hidden />}
            {job.verified ? "Checked: it is on the company's own careers page." : "Not fully checked yet. Look at the company's website before you apply, and never pay to apply."}
          </p>

          {scored && <Fit job={job} scored={scored} mine={skills} />}

          <h3 className="mt-6 text-sm font-semibold text-ink">About the role</h3>
          {details.status === 'ready' ? (
            details.details.description ? (
              <p className="mt-2 text-[14.5px] leading-relaxed whitespace-pre-line text-ink-2">{details.details.description}</p>
            ) : (
              <p className="mt-2 text-sm text-muted">We don't have the description. Press Apply to read it on the company's site.</p>
            )
          ) : details.status === 'error' ? (
            <p className="mt-2 text-sm text-muted">We couldn't load the description. Press Apply to read it on the company's site.</p>
          ) : (
            <div className="mt-3 space-y-2" aria-label="Loading description">
              {[92, 100, 84, 70].map((w) => (
                <div key={w} className="h-3 animate-pulse rounded bg-subtle" style={{ width: `${w}%` }} />
              ))}
            </div>
          )}

          {company && <CompanyFacts name={name} company={company} />}

          {details.status === 'ready' && (details.details.verify_reasons?.length ?? 0) > 0 && (
            <details className="mt-6">
              <summary className="cursor-pointer text-sm font-semibold text-ink">How we checked this job</summary>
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
            </details>
          )}
        </div>

        <footer className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3.5 sm:px-6">
          <a
            href={job.apply_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-10 min-w-32 flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand text-sm font-semibold text-white hover:bg-[#27272a]"
          >
            Apply <ArrowUpRight className="size-4" aria-hidden />
          </a>
          <button
            type="button"
            onClick={() => setTailoring(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-line px-3.5 text-sm font-medium text-ink hover:bg-subtle"
          >
            <Wand2 className="size-4" aria-hidden /> Tailor and apply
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
            <NotForMe
              job={job}
              name={name}
              up
              onPick={(reason) => {
                onHide(reason)
                onClose()
              }}
              className="grid size-10 place-items-center rounded-lg border border-line text-muted hover:bg-subtle hover:text-ink"
            />
          )}
        </footer>
      </aside>
      {tailoring && (
        <TailorPanel job={job} company={name} description={details.status === 'ready' ? (details.details.description ?? '') : ''} onClose={() => setTailoring(false)} />
      )}
    </div>
  )
}
