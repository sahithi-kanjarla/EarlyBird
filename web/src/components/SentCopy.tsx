import { Download } from 'lucide-react'
import { useState } from 'react'
import { download, pdfBlob } from '../lib/tailor'
import { getSaved, type Saved } from '../lib/vault'

/** What was sent for one job: readable after the job closes. Loaded when opened. */
export function SentCopy({ id }: { id: string }) {
  const [a, setA] = useState<Saved | null>(null)
  const load = () => void getSaved(id).then((x) => setA(x ?? null)).catch(() => setA(null))
  return (
    <details className="mt-2 text-[13px]" onToggle={(e) => e.currentTarget.open && !a && load()}>
      <summary className="cursor-pointer font-medium text-ink-2 select-none">What you sent</summary>
      {a && (
        <div className="mt-2 space-y-3 border-l-2 border-line pl-3 text-ink-2">
          <p>
            {a.state === 'sent' ? `Applied ${new Date(a.appliedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}` : 'Prepared, not marked as applied yet'} · <span className="break-all text-muted">{a.id}</span>
          </p>
          {a.resume ? (
            <button type="button" onClick={() => download(a.resume!.name, new Blob([pdfBlob(a.resume!.base64)], { type: a.resume!.type }))} className="inline-flex items-center gap-1.5 font-medium text-ink underline">
              <Download className="size-3.5" aria-hidden /> {a.resume.name}
            </button>
          ) : (
            <p className="text-muted">No copy of the resume was kept.</p>
          )}
          {a.letter && (
            <details>
              <summary className="cursor-pointer font-medium">Cover letter</summary>
              <p className="mt-1 whitespace-pre-line">{a.letter}</p>
            </details>
          )}
          {a.answers.length > 0 && (
            <details>
              <summary className="cursor-pointer font-medium">Your answers ({a.answers.length})</summary>
              <dl className="mt-1 space-y-2">
                {a.answers.map((x, i) => (
                  <div key={i}>
                    <dt className="font-medium break-words text-ink">{x.question}</dt>
                    <dd className="break-words whitespace-pre-line">{x.answer || 'Left empty'}</dd>
                  </div>
                ))}
              </dl>
            </details>
          )}
          <details>
            <summary className="cursor-pointer font-medium">Job description</summary>
            <p className="mt-1 max-h-96 overflow-y-auto whitespace-pre-line">{a.description || 'No copy was kept.'}</p>
          </details>
        </div>
      )}
    </details>
  )
}
