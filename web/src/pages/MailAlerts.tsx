import { ArrowUpRight, Check, ChevronDown, MailSearch, Plus, Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { AddCompany } from '../components/AddCompany'
import { JobRow } from '../components/JobRow'
import { EmptyState, PageHeader } from '../components/Page'
import { Badge, Card, CardHeader } from '../components/ui'
import { FEED_URL } from '../lib/config'
import { sinceLabel } from '../lib/fresh'
import { readLink } from '../lib/inbox'
import { companyBook, mailRank, ruledOut, viewMailJobs, type MailJob, type MailJobs, type MailJobView } from '../lib/mailJobs'
import { boardUrl, loadCompanyIndex, type IndexRow } from '../lib/posts'
import type { ProfileStore } from '../lib/profile'
import { move } from '../lib/tracker'
import type { PageProps } from './types'

const PAGE = 30

/** How to turn alerts on, per site. */
const STEPS: { site: string; url: string; how: string }[] = [
  { site: 'LinkedIn', url: 'https://www.linkedin.com/jobs/', how: 'Search a role and a place, set Date posted to Past 24 hours, then switch on the alert at the top of the results. Choose Daily and Email.' },
  { site: 'Naukri', url: 'https://www.naukri.com/', how: 'Search a role with 0 years of experience and your cities, then choose to save the search as a job alert and give it your Gmail address.' },
  { site: 'Wellfound', url: 'https://wellfound.com/jobs', how: 'Set role, Remote or India, and company size in the job filters, save the search, and allow email updates for new matches.' },
  { site: 'Indeed', url: 'https://in.indeed.com/', how: 'Search a role and city, sort by date, then enter your email in the box offering new jobs for this search.' },
  { site: 'Instahyre, Cutshort, Hirist, foundit, Internshala', url: 'https://www.instahyre.com/', how: 'Fill in your roles, places and experience in the profile, and leave job recommendation emails on in the notification settings.' },
]

function Steps() {
  return (
    <Card>
      <CardHeader title="Turn on job emails" sub="On each site, make one alert per job and city, and use your Gmail address. Press a site to see how." />
      <ul className="divide-y divide-line border-t border-line">
        {STEPS.map((s) => (
          <li key={s.site}>
            <details className="group/step">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 text-sm font-semibold text-ink hover:bg-subtle/60 [&::-webkit-details-marker]:hidden">
                {s.site} <ChevronDown className="size-4 shrink-0 text-muted transition-transform group-open/step:rotate-180" aria-hidden />
              </summary>
              <div className="px-5 pb-4 text-sm text-ink-2">
                <p>{s.how}</p>
                <a href={s.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 font-semibold text-ink underline underline-offset-2">
                  Open the site <ArrowUpRight className="size-3.5" aria-hidden />
                </a>
              </div>
            </details>
          </li>
        ))}
      </ul>
      <p className="border-t border-line px-5 py-3 text-[13px] text-muted">Names on those sites may differ a little. We never sign in to them: we only read the emails they send you.</p>
    </Card>
  )
}

/** One job known only from an alert email. */
function AlertRow({ m, note, tracked, onApplied, onDismiss, below, children }: { m: MailJob; note?: string; tracked: boolean; onApplied: () => void; onDismiss: () => void; below?: React.ReactNode; children?: React.ReactNode }) {
  const small = 'inline-flex h-8 items-center gap-1 rounded-lg border border-line px-2.5 text-[13px] font-medium text-ink-2 hover:bg-subtle'
  return (
    <li className="border-t border-line px-5 py-4 first:border-t-0">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-64">
          <h3 className="text-[15px] leading-snug font-semibold text-ink">
            <a href={m.link} target="_blank" rel="noreferrer" className="hover:underline">
              {m.title}
            </a>
          </h3>
          <p className="mt-0.5 text-[13px] text-muted">
            <span className="font-medium text-ink-2">{m.company}</span>
            {m.place && ` · ${m.place}`}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge tone="outline">Not checked</Badge>
            <span className="text-xs text-muted">
              from {m.site}’s email{note ? ` · ${note}` : ''}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {children}
          <button type="button" onClick={onApplied} disabled={tracked} className={small} title="Add it to your tracker as applied">
            <Check className="size-3.5" aria-hidden /> {tracked ? 'In your tracker' : 'I applied'}
          </button>
          <a href={m.link} target="_blank" rel="noreferrer" className={small}>
            {m.direct === false ? 'Open the email' : `Open on ${m.site}`} <ArrowUpRight className="size-3.5" aria-hidden />
          </a>
          <button type="button" onClick={onDismiss} aria-label={`Remove ${m.title} at ${m.company}`} title="Remove" className="grid size-8 place-items-center rounded-lg text-faint hover:bg-subtle hover:text-ink">
            <X className="size-4" />
          </button>
        </div>
      </div>
      {below && <div className="mt-3 rounded-lg border border-line p-3">{below}</div>}
    </li>
  )
}

export function MailAlerts({ feed, now, saved, hidden, openJob, profile, scored, tracker, mail, profileStore }: PageProps & { mail: MailJobs; profileStore: ProfileStore }) {
  const [index, setIndex] = useState<IndexRow[]>([])
  const [showOut, setShowOut] = useState(false)
  const [limit, setLimit] = useState(PAGE)
  const [adding, setAdding] = useState<string | null>(null) // the alert whose company is being added
  useEffect(() => {
    let live = true
    void loadCompanyIndex(FEED_URL).then((rows) => live && setIndex(rows))
    return () => {
      live = false
    }
  }, [])
  const link = readLink()
  const views = useMemo(() => {
    const open = mail.jobs.filter((j) => !mail.dismissed.has(j.id))
    return viewMailJobs(open, feed, companyBook(index, feed.companies))
  }, [mail, feed, index])
  const { fit, out } = useMemo(() => {
    const kept: MailJobView[] = []
    const dropped: { v: MailJobView; why: string }[] = []
    for (const v of views) {
      // The careers-page version was judged with everything we know about it.
      const why = v.kind === 'verified' ? (scored.get(v.job.id)?.match?.whyNot ?? null) : ruledOut(v.mail, profile)
      if (why) dropped.push({ v, why })
      else kept.push(v)
    }
    const order = (v: MailJobView) => (v.kind === 'verified' ? 3 : mailRank(v.mail, profile))
    kept.sort((a, b) => order(b) - order(a) || b.mail.at.localeCompare(a.mail.at))
    return { fit: kept, out: dropped }
  }, [views, scored, profile])

  const row = (v: MailJobView, note?: string) => {
    if (v.kind === 'verified') {
      return (
        <JobRow
          key={v.mail.id}
          job={v.job}
          company={feed.companies[v.job.company_id]}
          now={now}
          saved={saved.items.has(v.job.id)}
          onSave={() => saved.toggle(v.job.id)}
          onHide={(reason) => (mail.dismiss(v.mail.id), hidden.hide(v.job.id, reason))}
          onOpen={() => openJob(v.job)}
          scored={scored.get(v.job.id)}
        />
      )
    }
    const m = v.mail
    const id = `alert:${m.id}`
    const entry = v.kind === 'tracked' ? index.find((r) => r[0] === v.companyId) : undefined
    const board = entry && (boardUrl(entry[2], entry[3]) ?? `https://${entry[0]}`)
    const about = [sinceLabel(m.at, now), note, v.kind === 'tracked' ? 'not among the jobs its careers page posted in the last 30 days' : null]
    const button = 'inline-flex h-8 items-center gap-1 rounded-lg border border-line px-2.5 text-[13px] font-medium text-ink-2 hover:bg-subtle'
    return (
      <AlertRow
        key={m.id}
        m={m}
        note={about.filter(Boolean).join(' · ')}
        tracked={!!tracker.data.items[id]}
        onApplied={() => tracker.update((t) => move(t, id, 'applied', new Date(), { id, title: m.title, company: m.company, apply_url: m.link, location: m.place }))}
        onDismiss={() => mail.dismiss(m.id)}
        below={v.kind === 'new' && adding === m.id && <AddCompany profileStore={profileStore} initialName={m.company} />}
      >
        {board && (
          <a href={board} target="_blank" rel="noreferrer" className={button}>
            Its careers page <ArrowUpRight className="size-3.5" aria-hidden />
          </a>
        )}
        {v.kind === 'new' && (
          <>
            <a href={`https://www.google.com/search?${new URLSearchParams({ q: `"${m.company}" careers` })}`} target="_blank" rel="noreferrer" className={button} title="A company we don't check yet. Look for its own careers page before you apply.">
              <Search className="size-3.5" aria-hidden /> Check the company
            </a>
            <button type="button" onClick={() => setAdding(adding === m.id ? null : m.id)} aria-expanded={adding === m.id} className={button} title="Found its careers page? Ask JobScoop to follow it.">
              <Plus className="size-3.5" aria-hidden /> Add company
            </button>
          </>
        )}
      </AlertRow>
    )
  }

  const verified = fit.filter((v) => v.kind === 'verified').length
  return (
    <div className="space-y-6">
      <PageHeader
        title="Jobs from email"
        sub="Jobs from the alert emails that LinkedIn, Naukri and other sites send you, in one list. Only you can see it."
      />
      {!link ? (
        <Card>
          <EmptyState icon={<MailSearch className="size-5" />} title="Connect your Gmail to start">
            <p>It takes about 10 minutes, once. A small script in your own Google account reads only job emails. Nothing is sent to us.</p>
            <a href="#/profile" className="mt-4 inline-flex h-9 items-center rounded-lg bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-[#27272a]">
              Connect Gmail
            </a>
          </EmptyState>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          {link.version !== undefined && link.version < 2 && (
            <p className="border-b border-line bg-fresh-soft px-5 py-3 text-sm text-fresh-ink">
              Your script is an older version that skips job alerts. Paste the new gmail/JobScoop.gs over it, run setup, then Deploy → Manage deployments → Edit → New version. Your link stays the same.
            </p>
          )}
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-5 py-3 text-sm text-muted">
            <p aria-live="polite">
              <span className="font-semibold text-ink">{fit.length}</span> {fit.length === 1 ? 'job' : 'jobs'} from the last 14 days
              {verified > 0 && `, ${verified} also on the company’s own careers page`}
            </p>
            <span className="flex gap-3 text-[13px]">
              {mail.dismissed.size > 0 && (
                <button type="button" onClick={mail.restore} className="font-semibold text-brand hover:underline">
                  Bring back {mail.dismissed.size} removed
                </button>
              )}
              {out.length > 0 && (
                <button type="button" onClick={() => setShowOut((v) => !v)} aria-pressed={showOut} className="font-semibold text-brand hover:underline">
                  {showOut ? 'Only jobs that fit' : `Also show ${out.length} that don’t fit you`}
                </button>
              )}
            </span>
          </div>
          {fit.length || showOut ? (
            <ul>
              {fit.slice(0, limit).map((v) => row(v))}
              {showOut && out.map(({ v, why }) => row(v, why))}
            </ul>
          ) : (
            <EmptyState icon={<MailSearch className="size-5" />} title="No alert jobs yet">
              <p>Turn on the alerts below. We look for new emails every 2 hours.</p>
            </EmptyState>
          )}
          {fit.length > limit && (
            <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="block w-full border-t border-line py-3 text-[13px] font-semibold text-ink-2 hover:bg-subtle">
              Show {Math.min(PAGE, fit.length - limit)} more
            </button>
          )}
          <p className="border-t border-line px-5 py-3 text-[13px] text-muted">
            Not checked means we know only what the email said. The job may be closed or fake: check the company, and never pay to apply.
          </p>
        </Card>
      )}
      <Steps />
    </div>
  )
}
