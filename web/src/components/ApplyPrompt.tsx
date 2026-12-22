import { Check } from 'lucide-react'
import type { JobSnapshot } from '../lib/tracker'

/** "Did you apply?" after the user clicked Apply and came back to the tab. */
export function ApplyPrompt({ job, onYes, onNo }: { job: JobSnapshot; onYes: () => void; onNo: () => void }) {
  return (
    <div
      role="dialog"
      aria-label="Did you apply?"
      className="fixed inset-x-3 bottom-3 z-[70] mx-auto max-w-md rounded-xl border border-line bg-surface p-4 shadow-xl sm:right-6 sm:left-auto sm:bottom-6"
    >
      <p className="text-sm font-semibold text-ink">Did you apply?</p>
      <p className="mt-0.5 truncate text-sm text-muted">
        {job.title} at {job.company}
      </p>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={onYes}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-sm font-semibold text-white hover:bg-[#27272a]"
        >
          <Check className="size-4" aria-hidden /> Yes, track it
        </button>
        <button
          type="button"
          onClick={onNo}
          className="inline-flex h-9 items-center rounded-lg border border-line px-3.5 text-sm font-medium text-ink hover:bg-subtle"
        >
          Not yet
        </button>
      </div>
    </div>
  )
}
