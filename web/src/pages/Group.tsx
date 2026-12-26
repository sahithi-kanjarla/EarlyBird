import { ArrowLeft, ArrowUpRight, ChevronDown, Loader2, Star, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ReviewLines } from '../components/ReviewLines'
import { PageHeader } from '../components/Page'
import { Badge, Card, CardHeader } from '../components/ui'
import { handOver } from '../lib/apply'
import { loadBank, loadTemplate } from '../lib/byok'
import { candidates, firstTicks, MAX_GROUP, pausedCompanies, suggestions, type Candidate } from '../lib/group'
import { sendGroup } from '../lib/helper'
import { savedDescription } from '../lib/details'
import { tailorFor } from '../lib/makeResume'
import { jobCountry } from '../lib/places'
import { readPosting } from '../lib/postings'
import { hasEmail, loadContact, resumeHeader } from '../lib/resumeHeader'
import type { ResumePdf } from '../lib/resumePdf'
import { useStoredSet } from '../lib/store'
import type { PageProps } from './types'

const main = 'inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-[#27272a] disabled:opacity-50'

interface Made {
  c: Candidate
  text: string
  pdf: ResumePdf | null
  gaps: string[]
  problem: string
}

function openPdf(bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  window.open(url, '_blank', 'noopener')
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Tick jobs, look at their resumes, and hand the group to the Apply Helper. */
export function Group({ feed, scored, tracker, saved, profile, openJob }: PageProps) {
  const favourites = useStoredSet('jobscoop:favourites')
  const list = useMemo(() => candidates(feed, scored, tracker.data, saved.items, favourites.items), [feed, scored, tracker.data, saved.items, favourites.items])
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const [made, setMade] = useState<Made[]>([])
  const [use, setUse] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [sent, setSent] = useState(false)
  const [name, setName] = useState('')
  const ticks = picked ?? firstTicks(list)
  const able = list.filter((c) => !c.blocked)
  const not = list.filter((c) => c.blocked)
  const more = useMemo(() => suggestions(feed, scored, tracker.data, list), [feed, scored, tracker.data, list])
  const chosen = [...able, ...more].filter((c) => ticks.has(c.job.id))
  const bank = useMemo(() => loadBank(), [])
  const template = useMemo(() => loadTemplate(), [])
  const names = useMemo(() => new Map(Object.entries(feed.companies).map(([id, c]) => [c.name.toLowerCase(), id])), [feed])

  const tick = (id: string) => {
    const next = new Set(ticks)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPicked(next)
    setMade([])
    setSent(false)
  }
  const addFavourite = () => {
    const id = names.get(name.trim().toLowerCase())
    if (!id) return setMsg('Pick a company from the list.')
    if (!favourites.items.has(id)) favourites.toggle(id)
    setName('')
    setMsg('')
    setPicked(null)
  }

  const prepare = async (thenOpen: boolean) => {
    if (!bank) return
    setMsg('')
    setSent(false)
    const header = resumeHeader(template, bank, profile, loadContact())
    if (!hasEmail(header)) return setMsg('Your resume has no email yet. Open one job, press Tailor resume, and add it there.')
    const out: Made[] = []
    setBusy(`Making ${chosen.length} ${chosen.length === 1 ? 'resume' : 'resumes'}…`)
    const make = async (c: Candidate): Promise<Made> => {
      try {
        const p = await readPosting(c.job.id)
        const text = p.state === 'open' ? p.text : await savedDescription(c.job)
        const input = { title: c.job.title, company: c.company, text }
        const t = await tailorFor(input, bank, template ?? '', header)
        const problem = p.state === 'closed' ? 'This job is closed' : text.length < 200 ? 'We could not read the full job description. Use Tailor resume on this job' : ''
        return { c, text, pdf: problem ? null : t.pdf, gaps: t.result.gaps, problem }
      } catch (e) {
        return { c, text: '', pdf: null, gaps: [], problem: (e as Error).message }
      }
    }
    // Three at a time: quick, and still polite to the companies' sites.
    for (let i = 0; i < chosen.length; i += 3) {
      out.push(...(await Promise.all(chosen.slice(i, i + 3).map(make))))
      setMade([...out])
    }
    // Every line is the user's own, word for word, so the good ones come ticked.
    const good = out.filter((m) => m.pdf)
    setUse(new Set(good.map((m) => m.c.job.id)))
    setBusy('')
    if (thenOpen && good.length) await send(good)
  }

  const ready = made.filter((m) => m.pdf && use.has(m.c.job.id))
  const send = async (ready: Made[]) => {
    setBusy('Handing them over…')
    setMsg('')
    try {
      const who = resumeHeader(template, bank!, profile, loadContact()).name
      for (const m of ready) {
        const { job } = m.c
        const { how } = await handOver({ job: { id: job.id, title: job.title, company: m.c.company, applyUrl: job.apply_url, country: jobCountry(job.locations) }, description: m.text, pdf: m.pdf!.bytes, name: who, letter: '', text: m.pdf!.text })
        if (how === 'no helper') throw new Error('The Apply Helper is not in this browser, or needs an update.')
        if (how === 'not supported') throw new Error(`The helper cannot open the form for ${job.title} at ${m.c.company}. Untick it.`)
      }
      if (!(await sendGroup({ jobs: ready.map((m) => ({ id: m.c.job.id, score: m.c.score })), paused: pausedCompanies(tracker.data).slice(0, 500) }))) throw new Error('The Apply Helper did not answer.')
      setSent(true)
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const row = (c: Candidate) => (
    <li key={c.job.id} className="px-5 py-3">
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" checked={ticks.has(c.job.id)} disabled={!!busy || (!ticks.has(c.job.id) && chosen.length >= MAX_GROUP)} onChange={() => tick(c.job.id)} className="mt-1 size-4 accent-[#0a0a0a]" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold break-words text-ink">{c.job.title}</span>
          <span className="block text-[13px] text-muted">{c.company}</span>
        </span>
        {c.favourite && <Star className="mt-1 size-4 shrink-0 fill-ink text-ink" aria-label="Favourite company" />}
        <Badge>{c.score} match</Badge>
      </label>
    </li>
  )

  return (
    <div className="space-y-5">
      <PageHeader
        title="Apply to a group"
        sub="Tick jobs and press Fill. Each gets its own resume, and the Apply Helper fills the forms for you to check and submit."
        actions={
          <a href="#/tracker" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium text-ink hover:bg-subtle">
            <ArrowLeft className="size-4" aria-hidden /> Tracker
          </a>
        }
      />
      <Card>
        <CardHeader title="Favourite companies" sub="Their good matches come ticked below, for you to check." />
        <div className="flex flex-wrap items-center gap-2 px-5 pb-5">
          {[...favourites.items].map((id) => (
            <span key={id} className="inline-flex h-8 items-center gap-1 rounded-lg border border-line pr-1 pl-2.5 text-[13px] font-medium text-ink">
              {feed.companies[id]?.name ?? id}
              <button type="button" aria-label={`Remove ${feed.companies[id]?.name ?? id}`} onClick={() => (favourites.toggle(id), setPicked(null))} className="grid size-6 place-items-center rounded text-faint hover:text-ink">
                <X className="size-3.5" aria-hidden />
              </button>
            </span>
          ))}
          <form onSubmit={(e) => (e.preventDefault(), addFavourite())} className="flex gap-2">
            <input list="companies" value={name} onChange={(e) => setName(e.target.value)} aria-label="Add a favourite company" placeholder="Company name" className="h-8 w-48 rounded-lg border border-line bg-surface px-2.5 text-[13px]" />
            <datalist id="companies">
              {Object.values(feed.companies).slice(0, 3000).map((c, i) => (
                <option key={i} value={c.name} />
              ))}
            </datalist>
            <button type="submit" className="h-8 rounded-lg border border-line px-3 text-[13px] font-medium text-ink hover:bg-subtle">Add</button>
          </form>
        </div>
      </Card>

      <Card>
        <CardHeader title={`Jobs (${chosen.length} ticked)`} sub={`Your saved jobs, and matches at your favourites. Up to ${MAX_GROUP} at a time.`} />
        <ul className="divide-y divide-line border-t border-line">
          {able.map(row)}
          {!able.length && <li className="px-5 py-4 text-sm text-ink-2">{not.length ? 'The helper cannot fill the forms of the jobs you saved. They are listed below, with what to do.' : 'Save some jobs, or add a favourite company, and they show here.'}</li>}
        </ul>
        {more.length > 0 && (
          <>
            <h3 className="border-t border-line px-5 pt-4 pb-2 text-sm font-semibold text-ink">Good matches it can fill for you</h3>
            <ul className="divide-y divide-line">{more.map(row)}</ul>
          </>
        )}
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-4">
          <button type="button" disabled={!chosen.length || !!busy || !bank} onClick={() => void prepare(true)} className={main}>
            Fill {chosen.length || ''} {chosen.length === 1 ? 'application' : 'applications'}
          </button>
          <button type="button" disabled={!chosen.length || !!busy || !bank} onClick={() => void prepare(false)} className="h-10 rounded-lg border border-line px-4 text-sm font-medium text-ink hover:bg-subtle disabled:opacity-50">
            Look at the resumes first
          </button>
          {!bank && (
            <p className="text-sm text-ink-2">
              First add your resume on the <a href="#/profile" className="font-medium underline">Profile page</a>.
            </p>
          )}
          {busy && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted">
              <Loader2 className="size-4 animate-spin" aria-hidden /> {busy}
            </p>
          )}
          {msg && <p role="alert" className="text-sm font-medium text-ink">{msg}</p>}
        </div>
      </Card>

      {not.length > 0 && (
        <Card>
          <CardHeader title={`Apply to these yourself (${not.length})`} sub="They cannot join a group. Open one to make its resume, then apply on the company's site." />
          <ul className="divide-y divide-line border-t border-line">
            {not.map((c) => (
              <li key={c.job.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <span className="min-w-0 flex-1 basis-56">
                  <span className="block text-sm font-semibold break-words text-ink">{c.job.title}</span>
                  <span className="block text-[13px] text-muted">{c.company}</span>
                  <span className="block text-[13px] text-ink-2">{c.blocked}</span>
                </span>
                <button type="button" onClick={() => openJob(c.job)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium text-ink hover:bg-subtle">
                  Open job <ArrowUpRight className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {made.length > 0 && (
        <Card>
          <CardHeader title="The resumes" sub="Your own lines, word for word. Untick any you don't want to use." />
          <ul className="divide-y divide-line border-t border-line">
            {made.map((m) => (
              <li key={m.c.job.id} className="px-5 py-3">
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    disabled={!m.pdf}
                    checked={use.has(m.c.job.id)}
                    onChange={() => {
                      const next = new Set(use)
                      if (next.has(m.c.job.id)) next.delete(m.c.job.id)
                      else next.add(m.c.job.id)
                      setUse(next)
                    }}
                    className="mt-1 size-4 accent-[#0a0a0a]"
                  />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block font-semibold text-ink">
                      {m.c.job.title} at {m.c.company}
                    </span>
                    <span className="block text-[13px] text-muted">{m.problem || (m.gaps.length ? `It asks for, and you do not show: ${m.gaps.join(', ')}` : 'Nothing missing that we could find')}</span>
                  </span>
                </label>
                {m.pdf && (
                  <div className="mt-2 ml-7 text-sm">
                    <button type="button" onClick={() => openPdf(m.pdf!.bytes)} className="font-medium text-ink underline">
                      See the page
                    </button>
                    <details className="group/rev mt-2">
                      <summary className="flex cursor-pointer list-none items-center gap-1 font-medium text-ink-2">
                        What changed <ChevronDown className="size-4 transition-transform group-open/rev:rotate-180" aria-hidden />
                      </summary>
                      <div className="mt-2">
                        <ReviewLines bank={bank!} content={m.pdf.content} />
                      </div>
                    </details>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="space-y-2 border-t border-line px-5 py-4">
            <button type="button" disabled={!ready.length || !!busy} onClick={() => void send(ready)} className={main}>
              Open {ready.length || ''} in the Apply Helper
            </button>
            {sent ? (
              <p role="status" className="text-sm font-medium text-ink">Ready in the helper’s own window. Press Start filling there. Keep this tab open: it writes the answers to written questions.</p>
            ) : (
              <p className="text-[13px] text-muted">This sends nothing. You choose what happens next in the helper’s own window.</p>
            )}
          </div>
        </Card>
      )}
    </div>
  )
}
