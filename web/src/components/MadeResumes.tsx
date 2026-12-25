import { Download, Trash2 } from 'lucide-react'
import { letterReady } from '../lib/apply'
import { download, pdfBlob } from '../lib/tailor'
import type { Saved } from '../lib/vault'
import { Card, CardHeader } from './ui'

const file = (f: NonNullable<Saved['resume']>) => download(f.name, new Blob([pdfBlob(f.base64)], { type: f.type }))

/** Resumes made for a job the user has not applied to, newest first. */
export function MadeResumes({ list, onDelete }: { list: Saved[]; onDelete: (id: string) => void }) {
  if (!list.length) return null
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Resumes you made" sub="For jobs you have not applied to yet." />
      <ul className="divide-y divide-line border-t border-line">
        {list.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1 basis-56">
              <a href={a.applyUrl} target="_blank" rel="noreferrer" className="text-sm font-semibold break-words text-ink hover:underline">
                {a.title}
              </a>
              <p className="text-[13px] text-muted">
                {a.company} · {new Date(a.updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {a.resume && (
                <button type="button" onClick={() => file(a.resume!)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium text-ink hover:bg-subtle">
                  <Download className="size-4" aria-hidden /> Resume
                </button>
              )}
              {a.letter && (
                <button type="button" onClick={() => download(`${a.company} - Cover letter${letterReady(a.letter) ? '' : ' (draft)'}.txt`, a.letter)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium text-ink hover:bg-subtle">
                  <Download className="size-4" aria-hidden /> Letter
                </button>
              )}
              <button type="button" onClick={() => window.confirm(`Delete the resume for "${a.title}"?`) && onDelete(a.id)} aria-label={`Delete the resume for ${a.title}`} className="grid size-9 place-items-center rounded-lg text-faint hover:bg-subtle hover:text-ink">
                <Trash2 className="size-4" aria-hidden />
              </button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}
