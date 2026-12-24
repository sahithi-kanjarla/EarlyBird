import { Download } from 'lucide-react'
import { useState } from 'react'
import { download, pdfBlob } from '../lib/tailor'
import { keepFiles } from '../lib/retention'
import { getSaved, type Saved } from '../lib/vault'

const day = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })

/** What was sent for one job: readable after the job closes. Loaded when opened. */
export function SentCopy({ id, sent = true, goes }: { id: string; /** Applied, or only prepared. */ sent?: boolean; /** When the file will be removed to save space. */ goes?: Date }) {
  const [a, setA] = useState<Saved | null>(null)
  const load = () => void getSaved(id).then((x) => setA(x ?? null)).catch(() => setA(null))
  return (
    <details className="mt-2 text-[13px]" onToggle={(e) => e.currentTarget.open && !a && load()}>
      <summary className="cursor-pointer font-medium text-ink-2 select-none">{sent ? 'What you sent' : 'Your resume for this job'}</summary>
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
            <p className="text-muted">{a.fileRemovedAt ? `The PDF was removed on ${day(new Date(a.fileRemovedAt))} to save space. Its words are below.` : 'No copy of the resume was kept.'}</p>
          )}
          {a.resume && !a.keepFile && (
            <p>
              {goes && `The PDF goes on ${day(goes)} to save space. Its ${a.resumeText ? 'words stay' : 'name and your answers stay'}. `}
              <button type="button" onClick={() => void keepFiles([id], new Date()).then(load)} className="font-medium text-ink underline">
                Keep this file for good
              </button>
            </p>
          )}
          {a.keepFile && <p className="text-muted">This file is kept for good.</p>}
          {a.resumeText && (
            <details>
              <summary className="cursor-pointer font-medium">Resume as text</summary>
              <p className="mt-1 max-h-96 overflow-y-auto whitespace-pre-line">{a.resumeText}</p>
            </details>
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
