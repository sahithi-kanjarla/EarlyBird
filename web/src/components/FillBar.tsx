import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { MAX_GROUP, type Candidate } from '../lib/group'
import { makeResumes, openInHelper } from '../lib/groupRun'
import type { Profile } from '../lib/profile'
import type { TrackerData } from '../lib/tracker'

/** Follows the list while jobs are ticked: one press makes the resumes and opens the forms. */
export function FillBar({ chosen, profile, tracker, onClear }: { chosen: Candidate[]; profile: Profile | null; tracker: TrackerData; onClear: () => void }) {
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState<{ for: string; text: string } | null>(null)
  if (!chosen.length) return null
  const key = chosen.map((c) => c.job.id).join()
  const n = chosen.length
  const fill = async () => {
    const say = (text: string) => setNote({ for: key, text })
    setNote(null)
    setBusy(`Making ${n} ${n === 1 ? 'resume' : 'resumes'}…`)
    try {
      const made = await makeResumes(chosen, profile)
      const good = made.filter((m) => m.pdf)
      const left = made.filter((m) => !m.pdf).map((m) => `${m.c.company}: ${m.problem}.`).join(' ')
      if (!good.length) return say(left)
      setBusy('Opening the Apply Helper…')
      await openInHelper(good, profile, tracker)
      say(`Now press Start filling in the small window. Keep this tab open: it writes the answers to written questions.${left && ` Left out: ${left}`}`)
    } catch (e) {
      say((e as Error).message)
    } finally {
      setBusy('')
    }
  }
  const text = busy || (note?.for === key && note.text)
  return (
    <section aria-label="Ticked jobs" className="sticky bottom-3 z-30 space-y-2 rounded-xl border border-line-strong bg-surface p-3 shadow-pop">
      {text && (
        <p role="status" className="flex items-start gap-2 text-sm text-ink">
          {busy && <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden />}
          <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
        </p>
      )}
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-sm font-semibold text-ink">
          {n} ticked{n >= MAX_GROUP && <span className="font-normal text-muted"> (the most at once)</span>}
        </p>
        <button type="button" disabled={!!busy} onClick={onClear} className="h-10 px-2 text-[13px] font-semibold text-muted hover:text-ink disabled:opacity-50">
          Clear
        </button>
        <button type="button" disabled={!!busy} onClick={() => void fill()} className="h-10 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-[#27272a] disabled:opacity-50">
          Fill {n} {n === 1 ? 'application' : 'applications'}
        </button>
      </div>
    </section>
  )
}
