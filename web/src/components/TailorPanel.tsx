import { Copy, Download, ExternalLink, FileText, Laptop, KeyRound, Loader2, Wand2, X } from 'lucide-react'
import { useState } from 'react'
import { loadBank, loadSettings, loadTemplate, tailorByok } from '../lib/byok'
import { cx } from '../lib/cx'
import { Badge } from './ui'
import { download, openInOverleaf, pdfBlob, tailorLocal, useLocalApi, type TailorResult } from '../lib/tailor'
import { tailorRules } from '../lib/tailorRules'
import type { Job } from '../types'

type Tab = 'resume' | 'cover' | 'email' | 'linkedin'
const TABS: { id: Tab; label: string }[] = [
  { id: 'resume', label: 'Resume' },
  { id: 'cover', label: 'Cover letter' },
  { id: 'email', label: 'Email' },
  { id: 'linkedin', label: 'LinkedIn note' },
]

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

function Result({ r, slug }: { r: TailorResult; slug: string }) {
  const [tab, setTab] = useState<Tab>('resume')
  return (
    <div className="space-y-4">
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
            <p className="mt-2 text-[13px] text-muted">Not added to your resume. If you do have one, add it to projects.yaml and tailor again.</p>
          </>
        )}
        {r.short && <p className="mt-2 border-t border-line pt-2 text-[13px]">{r.short}</p>}
      </div>
      <details className="text-sm text-ink-2">
        <summary className="cursor-pointer font-medium">What we chose and why</summary>
        <ul className="mt-1 space-y-1 text-[13px] text-muted">
          {r.notes.slice(0, 2).map((n) => (
            <li key={n}>{n}</li>
          ))}
          {!!r.cut?.length && <li>Left out to fit one page: {r.cut.length} {r.cut.length === 1 ? 'line' : 'lines'}.</li>}
        </ul>
      </details>
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-line">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cx('-mb-px border-b-2 px-3 py-2 text-[13px] font-medium', tab === t.id ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink')}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'resume' && (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            {r.pages === 1
              ? 'One page. We checked the PDF.'
              : r.pages
                ? `${r.pages} pages: cut a line in Overleaf.`
                : r.mode !== 'local'
                  ? 'Made to fit one page. Open it in Overleaf to see the PDF.'
                  : `Not compiled: ${r.compile_error || 'no LaTeX engine'}. Open it in Overleaf.`}
          </p>
          <div className="flex flex-wrap gap-2">
            {r.pdf_base64 && (
              <button type="button" onClick={() => download(`${slug}.pdf`, pdfBlob(r.pdf_base64!))} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-sm font-semibold text-white hover:bg-[#27272a]">
                <Download className="size-4" aria-hidden /> PDF
              </button>
            )}
            <button type="button" onClick={() => download(`${slug}.tex`, r.tex, 'application/x-tex')} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3.5 text-sm font-medium text-ink hover:bg-subtle">
              <FileText className="size-4" aria-hidden /> .tex
            </button>
            <button type="button" onClick={() => openInOverleaf(r.tex, `${slug}.tex`)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3.5 text-sm font-medium text-ink hover:bg-subtle">
              <ExternalLink className="size-4" aria-hidden /> Open in Overleaf
            </button>
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer font-medium text-ink-2">Show the LaTeX</summary>
            <div className="mt-2">
              <CopyBox text={r.tex} />
            </div>
          </details>
        </div>
      )}
      {tab === 'cover' && <CopyBox text={r.cover_letter} />}
      {tab === 'email' && <CopyBox text={`Subject: ${r.email_subject}\n\n${r.email}`} />}
      {tab === 'linkedin' && <CopyBox text={r.linkedin} />}
      {r.hook?.source && (
        <p className="text-xs text-muted">
          Company hook from{' '}
          <a href={r.hook.url} target="_blank" rel="noreferrer" className="underline">
            {r.hook.source}
          </a>
          .
        </p>
      )}
      {!!r.refused.length && (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer">Fact check: {r.refused.length} AI line(s) refused</summary>
          <ul className="mt-1 list-disc pl-5">
            {r.refused.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

export function TailorPanel({ job, company, description, onClose }: { job: Job; company: string; description: string; onClose: () => void }) {
  const local = useLocalApi()
  const settings = loadSettings()
  const bank = loadBank()
  const template = loadTemplate()
  const filesReady = !!(bank && template)
  const [text, setText] = useState(description)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<TailorResult | null>(null)
  const slug = `${company}-${job.title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)

  const run = async (how: 'local' | 'byok' | 'rules') => {
    setBusy(true)
    setError('')
    try {
      const input = { title: job.title, company, text }
      if (how === 'local') setResult(await tailorLocal(job.id))
      else setResult(how === 'rules' ? tailorRules(input, bank!, template!) : await tailorByok(input, bank!, template!, settings!))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-ink/30" onClick={onClose} aria-hidden />
      <section role="dialog" aria-modal="true" aria-label="Tailor resume" className="relative max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-surface p-5 shadow-xl sm:rounded-2xl sm:p-6">
        <header className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-ink">Tailor your resume</h2>
            <p className="text-sm text-muted">
              {job.title} at {company}. Only facts from your project bank; gaps are listed, never filled in.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-lg text-muted hover:bg-subtle">
            <X className="size-5" aria-hidden />
          </button>
        </header>

        {!result && (
          <div className="space-y-3">
            {local.status === 'on' && (
              <button type="button" disabled={busy} onClick={() => run('local')} className="flex w-full items-start gap-3 rounded-lg border border-ink p-3 text-left hover:bg-subtle disabled:opacity-60">
                <Laptop className="mt-0.5 size-5 shrink-0" aria-hidden />
                <span>
                  <span className="block text-sm font-semibold text-ink">Tailor on your computer</span>
                  <span className="block text-xs text-muted">
                    Uses {local.profile === 'yours' ? 'your profile/ files' : 'the example profile (add profile/projects.yaml)'}, the full job description, and makes a PDF{local.engine ? ` with ${local.engine}` : ''}.{local.llm ? ' Your AI rewords lines, fact-checked.' : ' Rules only (no AI set).'}
                  </span>
                </span>
              </button>
            )}
            {filesReady ? (
              <div className="space-y-2 rounded-lg border border-line p-3">
                <label className="block text-sm font-semibold text-ink" htmlFor="jd-text">
                  Job description
                </label>
                <p className="text-xs text-muted">The saved text may be a snippet. Paste the full description from the posting for a better match.</p>
                <textarea id="jd-text" value={text} onChange={(e) => setText(e.target.value)} rows={6} className="w-full rounded-lg border border-line bg-surface p-2 text-sm text-ink-2" />
                <div className="flex flex-wrap gap-2">
                  {settings && (
                    <button type="button" disabled={busy || !text.trim()} onClick={() => run('byok')} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-sm font-semibold text-white hover:bg-[#27272a] disabled:opacity-60">
                      <KeyRound className="size-4" aria-hidden /> Tailor with AI
                    </button>
                  )}
                  <button type="button" disabled={busy || !text.trim()} onClick={() => run('rules')} className={cx('inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold disabled:opacity-60', settings ? 'border border-line text-ink hover:bg-subtle' : 'bg-brand text-white hover:bg-[#27272a]')}>
                    <Wand2 className="size-4" aria-hidden /> {settings ? 'Tailor without AI' : 'Tailor my resume'}
                  </button>
                </div>
                {!settings && (
                  <p className="text-xs text-muted">
                    Uses your own bullets, word for word. A free AI key (Profile page) also rewords them for this job, with every line fact-checked.
                  </p>
                )}
              </div>
            ) : (
              local.status !== 'on' && (
                <div className="rounded-lg border border-dashed border-line-strong p-3 text-sm text-ink-2">
                  <p className="font-semibold text-ink">Add your files once</p>
                  <p className="mt-1">
                    On the{' '}
                    <a href="#/profile" onClick={onClose} className="font-medium underline">
                      Profile page
                    </a>
                    , import projects.yaml and resume-template.tex. Then this button works on every job. No AI key needed.
                  </p>
                </div>
              )
            )}
            {busy && (
              <p className="flex items-center gap-2 text-sm text-muted">
                <Loader2 className="size-4 animate-spin" aria-hidden /> Tailoring… this takes a few seconds.
              </p>
            )}
            {error && <p className="text-sm text-fresh-ink">Couldn't tailor: {error}</p>}
          </div>
        )}
        {result && (
          <>
            <Result r={result} slug={slug || 'resume'} />
            <button type="button" onClick={() => setResult(null)} className="mt-4 text-sm font-medium text-muted underline">
              Start again
            </button>
          </>
        )}
      </section>
    </div>
  )
}
