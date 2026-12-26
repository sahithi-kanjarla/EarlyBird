import { ArrowUpRight, Copy, Download, ExternalLink, FileText, Laptop, Loader2, Wand2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { systemOf } from '../../../shared/job'
import { fileName, handOver, keepOnly, letterReady, type HandOver } from '../lib/apply'
import { BROWSER_AI, lockedFor } from '../lib/aiKey'
import { loadBank, loadSettings, loadTemplate } from '../lib/byok'
import { REPO } from '../lib/addCompany'
import { cx } from '../lib/cx'
import { tailorFor } from '../lib/makeResume'
import { jobCountry } from '../lib/places'
import { readPosting } from '../lib/postings'
import { loadStoredProfile } from '../lib/profile'
import { hasEmail, loadContact, resumeHeader, saveContact } from '../lib/resumeHeader'
import type { ResumePdf } from '../lib/resumePdf'
import { download, openInOverleaf, pdfBlob, tailorLocal, useLocalApi, type TailorResult } from '../lib/tailor'
import { rememberApplyClick } from '../lib/tracker'
import type { Job } from '../types'
import { ReviewLines } from './ReviewLines'
import { RulesForm } from './RulesForm'
import { Badge } from './ui'

type Tab = 'changes' | 'page' | 'cover' | 'email' | 'linkedin'
const TABS: { id: Tab; label: string }[] = [
  { id: 'changes', label: 'What changed' },
  { id: 'page', label: 'The page' },
  { id: 'cover', label: 'Cover letter' },
  { id: 'email', label: 'Email' },
  { id: 'linkedin', label: 'LinkedIn note' },
]
const main = 'inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-[#27272a] disabled:opacity-60'
const quiet = 'inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-sm font-medium text-ink hover:bg-subtle disabled:opacity-60'
const HELP = `https://github.com/${REPO}/blob/main/docs/apply-helper.md`

function CopyBox({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="relative">
      <pre className="max-h-[50vh] overflow-auto rounded-lg border border-line bg-subtle p-4 text-sm whitespace-pre-wrap text-ink-2">{text}</pre>
      <button
        type="button"
        onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}
        className="absolute top-2 right-2 inline-flex h-8 items-center gap-1 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-ink-2 hover:bg-subtle"
      >
        <Copy className="size-3.5" aria-hidden /> {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}

/** What the job asks for that the user's files do not show. */
function Gaps({ r, pdf }: { r: TailorResult; pdf: ResumePdf | null }) {
  const short = pdf ? pdf.short : r.short
  return (
    <div className="rounded-lg border border-line p-3 text-sm text-ink-2">
      <p className="font-semibold text-ink">{r.gaps.length ? 'This job asks for things your profile does not show' : 'Nothing missing that we could find'}</p>
      {r.gaps.length > 0 && (
        <>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {r.gaps.map((g) => (
              <li key={g}>
                <Badge tone="outline">{g}</Badge>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[13px] text-muted">Not added to your resume. If you do have one, add it on your Profile page and tailor again.</p>
        </>
      )}
      {short && <p className="mt-2 border-t border-line pt-2 text-[13px]">{short}</p>}
      {!!pdf?.lost.length && <p className="mt-2 border-t border-line pt-2 text-[13px]">The PDF cannot show these characters and leaves them out: {pdf.lost.join(' ')}</p>}
    </div>
  )
}

/** The page itself, as Chrome shows a PDF. */
function PagePreview({ bytes }: { bytes: Uint8Array }) {
  const url = useMemo(() => URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' })), [bytes])
  return (
    <div className="space-y-2">
      <iframe title="Your resume" src={`${url}#toolbar=0&view=FitH`} className="hidden h-[60vh] w-full rounded-lg border border-line sm:block" />
      <a href={url} target="_blank" rel="noreferrer" className="text-sm font-medium text-ink underline">
        Open it in a new tab
      </a>
    </div>
  )
}

/** Email and phone for a user without a LaTeX template. */
function ContactForm({ onSave }: { onSave: () => void }) {
  const [c, setC] = useState(loadContact)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        saveContact(c)
        onSave()
      }}
      className="rounded-lg border border-ink p-3 text-sm"
    >
      <p className="font-semibold text-ink">Your resume has no email yet</p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        {(['email', 'phone'] as const).map((k) => (
          <label key={k} className="min-w-40 flex-1 text-[13px] font-medium text-ink-2">
            {k === 'email' ? 'Email' : 'Phone (optional)'}
            <input type={k === 'email' ? 'email' : 'tel'} required={k === 'email'} value={c[k]} onChange={(e) => setC({ ...c, [k]: e.target.value })} className="mt-1 h-9 w-full rounded-lg border border-line bg-surface px-2" />
          </label>
        ))}
        <button type="submit" className={quiet}>Add</button>
      </div>
    </form>
  )
}

/** After "Use this resume": where to go now. */
function Next({ how, form, helperAsked }: { how: HandOver; form: string; helperAsked: boolean }) {
  return (
    <div role="status" className="space-y-2 rounded-lg border border-ink p-4 text-sm text-ink-2">
      {how === 'sent' ? (
        <>
          <p className="font-semibold text-ink">Your resume is ready for this job</p>
          <p>On the application form, click the JobScoop icon, then <b>Fill this form</b>. It attaches this resume and fills your details. Written questions are answered by your AI. Keep this tab open meanwhile. Check everything and press Submit yourself.</p>
        </>
      ) : (
        <>
          <p className="font-semibold text-ink">Your resume is downloaded</p>
          <p>
            {how === 'not supported' ? 'The Apply Helper cannot fill this company’s form yet. Attach the PDF yourself.' : 'The Apply Helper is not in this browser, or needs an update. Attach the PDF yourself, or '}
            {helperAsked && (
              <a href={HELP} target="_blank" rel="noreferrer" className="font-medium text-ink underline">
                set up the helper
              </a>
            )}
            {helperAsked && '.'}
          </p>
        </>
      )}
      <a href={form} target="_blank" rel="noreferrer" className={main}>
        Open the form <ArrowUpRight className="size-4" aria-hidden />
      </a>
    </div>
  )
}

/** Whether AI wrote this version, and the button that asks it to. */
function AiBar({ r, pdf, onRun, onClose }: { r: TailorResult; pdf: ResumePdf; onRun: () => void; onClose: () => void }) {
  const settings = loadSettings()
  const locked = !settings && lockedFor()
  const byAi = r.mode === 'byok'
  const points = [...pdf.content.experience, ...pdf.content.projects].flatMap((c) => c.bullets.map((b) => !c.entry.bullets.includes(b)))
  const changed = points.filter(Boolean).length
  const said = !byAi
    ? 'Made without AI: your own points, word for word.'
    : changed
      ? `AI reworded ${changed} of ${points.length} points. Read each one before you use it.`
      : 'AI kept your points as they were.'
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3 text-sm">
      <div className="min-w-52 flex-1">
        <p className="font-semibold text-ink">{said}</p>
        <p className="mt-0.5 text-[13px] text-muted">
          {!settings
            ? 'AI can reword them in this job’s terms. It is optional.'
            : settings.baseUrl === BROWSER_AI
              ? 'The AI runs in your browser. Nothing is sent.'
              : `Rewording sends the job text and your resume facts to ${settings.baseUrl.replace(/^https?:\/\//, '').split('/')[0]}.`}
        </p>
      </div>
      {settings ? (
        <button type="button" onClick={onRun} className={byAi ? quiet : main}>
          <Wand2 className="size-4" aria-hidden /> {byAi ? 'Reword again' : 'Reword with AI'}
        </button>
      ) : (
        <a href="#/profile?ai" onClick={onClose} className={quiet}>
          {locked ? 'Unlock your AI key' : 'Set up AI'}
        </a>
      )}
    </div>
  )
}

interface Props {
  job: Job
  company: string
  description: string
  onClose: () => void
}

/** Make a one-page resume for one job, show what changed, and hand it to the form. */
export function TailorPanel({ job, company, description, onClose }: Props) {
  const local = useLocalApi()
  const settings = loadSettings()
  const bank = useMemo(() => loadBank(), [])
  const template = useMemo(() => loadTemplate(), [])
  const [text, setText] = useState(description)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [closed, setClosed] = useState(false)
  const [result, setResult] = useState<TailorResult | null>(null)
  const [pdf, setPdf] = useState<ResumePdf | null>(null)
  const [tab, setTab] = useState<Tab>('changes')
  const [letter, setLetter] = useState('')
  const [withLetter, setWithLetter] = useState(false)
  const [kept, setKept] = useState(false)
  const [next, setNext] = useState<{ how: HandOver; form: string } | null>(null)
  const started = useRef(false)
  const slug = `${company}-${job.title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'resume'
  const header = () => resumeHeader(template, bank!, loadStoredProfile(), loadContact())

  const run = async (how: 'local' | 'byok' | 'rules', jd = text) => {
    setBusy(how === 'byok' ? 'Writing with AI and checking every line…' : 'Making your resume…')
    setError('')
    setNext(null)
    setKept(false)
    try {
      const input = { title: job.title, company, text: jd }
      const made = how === 'local' ? { result: await tailorLocal(job.id), pdf: null } : await tailorFor(input, bank!, template ?? '', header(), how === 'byok' ? settings : null)
      const r = made.result
      setPdf(made.pdf)
      setResult(r)
      setLetter(r.cover_letter)
      setWithLetter(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  // Start at once: read the whole job description, then make the resume with the user's own words.
  useEffect(() => {
    if (started.current || !bank) return
    started.current = true
    setBusy('Reading the full job description…')
    void readPosting(job.id).then((p) => {
      if (p.state === 'closed') setClosed(true)
      const full = p.state === 'open' && p.text.length > description.length ? p.text : description
      setText(full)
      return run('rules', full)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const accept = async () => {
    if (!pdf || !result) return
    setBusy('Getting it ready…')
    setError('')
    try {
      const name = header().name
      const send = withLetter ? letter : ''
      const done = await handOver({ job: { id: job.id, title: job.title, company, applyUrl: job.apply_url, country: jobCountry(job.locations) }, description: text, pdf: pdf.bytes, name, letter: send, text: pdf.text })
      if (done.how !== 'sent') download(fileName(name, company, 'Resume'), new Blob([pdf.bytes as BlobPart], { type: 'application/pdf' }))
      rememberApplyClick({ id: job.id, title: job.title, company, apply_url: job.apply_url, location: job.locations.slice(0, 2).join(', ') }, new Date())
      window.open(done.form, '_blank', 'noopener,noreferrer')
      setNext(done)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  /** Keep and download, nothing else: no form opens and nothing is marked as applied. */
  const onlyKeep = async () => {
    if (!pdf) return
    setError('')
    try {
      const pack = await keepOnly({ job: { id: job.id, title: job.title, company, applyUrl: job.apply_url }, description: text, pdf: pdf.bytes, name: header().name, letter, text: pdf.text })
      download(pack.resume.name, new Blob([pdf.bytes as BlobPart], { type: 'application/pdf' }))
      setKept(true)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-ink/30" onClick={onClose} aria-hidden />
      <section role="dialog" aria-modal="true" aria-label="Tailor resume" className="relative flex max-h-[92dvh] w-full max-w-3xl flex-col rounded-t-2xl bg-surface shadow-xl sm:rounded-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
          <div>
            <h2 className="text-lg font-semibold text-ink">Your resume for this job</h2>
            <p className="text-sm text-muted">
              {job.title} at {company}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-lg text-muted hover:bg-subtle">
            <X className="size-5" aria-hidden />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
          {closed && <p className="rounded-lg border border-ink p-3 text-sm font-semibold text-ink">This job is closed on the company's own site. You can no longer apply.</p>}
          {!bank && (
            <div className="rounded-lg border border-dashed border-line-strong p-3 text-sm text-ink-2">
              <p className="font-semibold text-ink">Add your resume once</p>
              <p className="mt-1">
                On the{' '}
                <a href="#/profile" onClick={onClose} className="font-medium underline">
                  Profile page
                </a>
                , choose your resume PDF or fill in a short form. Then this works on every job. No AI needed.
              </p>
            </div>
          )}
          {busy && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted">
              <Loader2 className="size-4 animate-spin" aria-hidden /> {busy}
            </p>
          )}
          {error && <p role="alert" className="text-sm font-medium text-ink">Something went wrong: {error}</p>}
          {next && <Next how={next.how} form={next.form} helperAsked={next.how === 'no helper'} />}

          {result && (
            <>
              {pdf && !hasEmail(header()) && <ContactForm onSave={() => void run('rules')} />}
              {pdf && !busy && !next && <AiBar r={result} pdf={pdf} onRun={() => void run('byok')} onClose={onClose} />}
              <Gaps r={result} pdf={pdf} />
              <div role="tablist" className="flex flex-wrap gap-1 border-b border-line">
                {TABS.filter((t) => pdf || (t.id !== 'changes' && t.id !== 'page')).map((t) => (
                  <button key={t.id} role="tab" type="button" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={cx('-mb-px border-b-2 px-3 py-2 text-[13px] font-medium', tab === t.id ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink')}>
                    {t.label}
                  </button>
                ))}
              </div>
              {tab === 'changes' && pdf && bank && <ReviewLines bank={bank} content={pdf.content} />}
              {tab === 'page' && pdf && <PagePreview bytes={pdf.bytes} />}
              {tab === 'cover' && (
                <div className="space-y-2">
                  <textarea aria-label="Cover letter" value={letter} onChange={(e) => setLetter(e.target.value)} rows={14} className="w-full rounded-lg border border-line bg-surface p-3 text-sm text-ink-2" />
                  <label className={cx('flex items-center gap-2 text-sm', letterReady(letter) ? 'text-ink' : 'text-muted')}>
                    <input type="checkbox" checked={withLetter && letterReady(letter)} disabled={!letterReady(letter)} onChange={(e) => setWithLetter(e.target.checked)} className="size-4 accent-[#0a0a0a]" />
                    Use this letter if the form asks for one
                  </label>
                  {!letterReady(letter) && <p className="text-[13px] text-muted">Replace the [brackets] with your own words first.</p>}
                </div>
              )}
              {tab === 'email' && <CopyBox text={`Subject: ${result.email_subject}\n\n${result.email}`} />}
              {tab === 'linkedin' && <CopyBox text={result.linkedin} />}
              {result.hook?.source && (
                <p className="text-xs text-muted">
                  Company hook from{' '}
                  <a href={result.hook.url} target="_blank" rel="noreferrer" className="underline">
                    {result.hook.source}
                  </a>
                  .
                </p>
              )}
              {!!result.refused.length && (
                <details className="text-xs text-muted">
                  <summary className="cursor-pointer">Fact check: {result.refused.length} AI line(s) refused</summary>
                  <ul className="mt-1 list-disc pl-5">
                    {result.refused.map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}

          {bank && !busy && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium text-ink-2">My resume rules</summary>
              <div className="mt-2">
                <RulesForm bank={bank} onSave={() => void run('rules')} />
              </div>
            </details>
          )}
          {bank && !busy && (
            <details className="text-sm" open={!result && !!error}>
              <summary className="cursor-pointer font-medium text-ink-2">Change the job text, or make it another way</summary>
              <div className="mt-2 space-y-3">
                <label className="block text-[13px] text-muted" htmlFor="jd-text">
                  The job description we read. Paste the full text here if something is missing.
                </label>
                <textarea id="jd-text" value={text} onChange={(e) => setText(e.target.value)} rows={6} className="w-full rounded-lg border border-line bg-surface p-2 text-sm text-ink-2" />
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={!text.trim()} onClick={() => void run('rules')} className={quiet}>
                    <Wand2 className="size-4" aria-hidden /> Make it again without AI
                  </button>
                  {local.status === 'on' && (
                    <button type="button" onClick={() => void run('local')} className={quiet}>
                      <Laptop className="size-4" aria-hidden /> Make it with LaTeX on this computer
                    </button>
                  )}
                  {result?.tex && (
                    <>
                      <button type="button" onClick={() => openInOverleaf(result.tex, `${slug}.tex`)} className={quiet}>
                        <ExternalLink className="size-4" aria-hidden /> Open in Overleaf
                      </button>
                      <button type="button" onClick={() => download(`${slug}.tex`, result.tex, 'application/x-tex')} className={quiet}>
                        <FileText className="size-4" aria-hidden /> .tex
                      </button>
                    </>
                  )}
                </div>
              </div>
            </details>
          )}
        </div>

        {result && !next && (
          <footer className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-4 sm:px-6">
            {pdf ? (
              <>
                <button type="button" disabled={!!busy || closed || !hasEmail(header())} onClick={() => void accept()} className={cx(main, 'flex-1')}>
                  Use this resume <ArrowUpRight className="size-4" aria-hidden />
                </button>
                <button type="button" disabled={!!busy || !hasEmail(header())} onClick={() => void onlyKeep()} className={cx(quiet, 'h-10')}>
                  <Download className="size-4" aria-hidden /> Just download
                </button>
                <p role="status" className="w-full text-xs text-muted">
                  {kept ? (
                    <>
                      Downloaded and kept. Find it any time in your <a href="#/tracker" onClick={onClose} className="font-medium text-ink underline">Tracker</a>, under “Resumes you made”. Nothing was marked as applied.
                    </>
                  ) : systemOf(job.id) ? (
                    '“Use this resume” opens the application form. “Just download” only keeps the PDF.'
                  ) : (
                    '“Use this resume” downloads the PDF and opens the application form.'
                  )}
                </p>
              </>
            ) : (
              <p className="text-sm text-ink-2">
                {result.pages === 1 ? 'One page. ' : result.pages ? `${result.pages} pages: cut a line. ` : `Not made: ${result.compile_error || 'no LaTeX engine'}. `}
                {result.pdf_base64 && (
                  <button type="button" onClick={() => download(`${slug}.pdf`, pdfBlob(result.pdf_base64!))} className="font-semibold underline">
                    Download the PDF
                  </button>
                )}
              </p>
            )}
          </footer>
        )}
      </section>
    </div>
  )
}
