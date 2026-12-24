import { Loader2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { OpenQuestions } from '../../../shared/messages'
import { loadBank, loadSettings } from '../lib/byok'
import { draftAnswer } from '../lib/drafts'
import { openQuestions, sendAnswers } from '../lib/helper'
import { readPosting } from '../lib/postings'
import { getSaved } from '../lib/vault'

interface Item {
  question: string
  answer: string
  ok: boolean
  busy: boolean
  note: string
}

/** The written questions of one form. The user writes or drafts each answer, and approves it.
 *  Only approved answers go back to the Apply Helper, for this one job. */
export function AnswerQuestions({ id, onClose }: { id: string; onClose: () => void }) {
  const [open, setOpen] = useState<OpenQuestions | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'none' | 'sent'>('loading')
  const [error, setError] = useState('')
  const settings = loadSettings()
  const bank = loadBank()

  useEffect(() => {
    openQuestions(id)
      .then((o) => {
        if (!o?.questions.length) return setState('none')
        setOpen(o)
        setItems(o.questions.map((question) => ({ question, answer: '', ok: false, busy: false, note: '' })))
        setState('ready')
      })
      .catch(() => setState('none'))
  }, [id])

  const change = (i: number, part: Partial<Item>) => setItems((all) => all.map((x, n) => (n === i ? { ...x, ...part } : x)))
  const draft = async (i: number) => {
    change(i, { busy: true, note: '' })
    try {
      const kept = (await getSaved(id))?.description
      const p = kept ? null : await readPosting(id)
      const text = kept ?? (p?.state === 'open' ? p.text : '')
      const d = await draftAnswer(items[i].question, { title: open!.title, company: open!.company, text }, bank!, settings!)
      change(i, { answer: d.text, ok: false, busy: false, note: d.warnings.length ? `Not in your files, so check or remove: ${d.warnings.join(', ')}` : 'Written by AI from your files. Read it and make it yours.' })
    } catch (e) {
      change(i, { busy: false, note: (e as Error).message })
    }
  }
  const approved = items.filter((x) => x.ok && x.answer.trim())
  const send = async () => {
    setError('')
    try {
      if (!(await sendAnswers(id, approved.map((x) => ({ question: x.question, answer: x.answer.trim() }))))) throw new Error('The Apply Helper did not answer.')
      setState('sent')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-ink/30" aria-hidden />
      <section role="dialog" aria-modal="true" aria-label="Written questions" className="relative flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-t-2xl bg-surface shadow-xl sm:rounded-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
          <div>
            <h2 className="text-lg font-semibold text-ink">Written questions</h2>
            {open && <p className="text-sm text-muted">{[open.title, open.company].filter(Boolean).join(' at ')}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-lg text-muted hover:bg-subtle">
            <X className="size-5" aria-hidden />
          </button>
        </header>
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 sm:px-6">
          {state === 'loading' && <p className="text-sm text-muted">Reading the questions…</p>}
          {state === 'none' && <p className="text-sm text-ink-2">No questions are waiting. On the application form, press Fill this form first.</p>}
          {state === 'sent' && <p role="status" className="text-sm font-medium text-ink">Sent. Go back to the application form and press Fill this form again.</p>}
          {state === 'ready' && (
            <>
              {!settings && <p className="text-sm text-muted">Write your answers here. With AI turned on (Profile page, AI help) you can also ask for a draft.</p>}
              {items.map((x, i) => (
                <div key={x.question} className="space-y-1.5">
                  <label htmlFor={`q${i}`} className="block text-sm font-semibold text-ink">
                    {x.question}
                  </label>
                  <textarea id={`q${i}`} rows={5} maxLength={9000} value={x.answer} onChange={(e) => change(i, { answer: e.target.value, ok: false })} className="w-full rounded-lg border border-line bg-surface p-2.5 text-sm text-ink-2" />
                  {x.note && <p className="text-[13px] text-muted">{x.note}</p>}
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <label className="flex items-center gap-2 text-ink">
                      <input type="checkbox" disabled={!x.answer.trim()} checked={x.ok} onChange={(e) => change(i, { ok: e.target.checked })} className="size-4 accent-[#0a0a0a]" />
                      I read this and it is true
                    </label>
                    {settings && bank && (
                      <button type="button" disabled={x.busy} onClick={() => void draft(i)} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium text-ink hover:bg-subtle disabled:opacity-60">
                        {x.busy && <Loader2 className="size-3.5 animate-spin" aria-hidden />} Draft with AI
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </>
          )}
          {error && <p role="alert" className="text-sm font-medium text-ink">{error}</p>}
        </div>
        {state === 'ready' && (
          <footer className="border-t border-line px-5 py-4 sm:px-6">
            <button type="button" disabled={!approved.length} onClick={() => void send()} className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-brand text-sm font-semibold text-white hover:bg-[#27272a] disabled:opacity-50">
              Use {approved.length || ''} approved {approved.length === 1 ? 'answer' : 'answers'}
            </button>
          </footer>
        )}
      </section>
    </div>
  )
}
