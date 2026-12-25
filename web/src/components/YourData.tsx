import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { Sync } from '../lib/useSync'
import { wipeBrowser } from '../lib/wipe'

/** Delete everything, in one place, with or without Google. */
export function YourData({ sync }: { sync: Sync }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const signedIn = sync.state !== 'off'
  const wipe = async (drive: boolean) => {
    const what = drive ? 'from this browser AND from your Google Drive' : 'from this browser'
    if (!confirm(`Delete all your JobScoop data ${what}? This cannot be undone. Download anything you want to keep first.`)) return
    setBusy(true)
    setError('')
    try {
      if (drive) await sync.deleteCopy()
      await wipeBrowser()
      window.location.hash = '#/today'
      window.location.reload()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  const btn = 'inline-flex min-h-11 items-center gap-2 rounded-lg border border-line px-4 text-sm font-semibold text-ink hover:bg-subtle disabled:opacity-50'
  return (
    <section aria-label="Delete my data" className="space-y-3 rounded-xl border border-line bg-surface p-4 text-sm text-ink-2 sm:p-6">
      <h2 className="text-base font-semibold text-ink">Delete my data</h2>
      <p>Your profile, resume facts, saved jobs, tracker, saved resumes and AI key. The Apply Helper extension keeps its own details; remove the extension to delete those.</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <button type="button" disabled={busy} onClick={() => void wipe(false)} className={btn}>
          <Trash2 className="size-4" aria-hidden /> Delete everything from this browser
        </button>
        {signedIn && (
          <button type="button" disabled={busy} onClick={() => void wipe(true)} className={btn}>
            <Trash2 className="size-4" aria-hidden /> Delete it here and in my Drive
          </button>
        )}
      </div>
      {signedIn && <p className="text-[13px] text-muted">Another device where you use JobScoop keeps its own copy until you delete it there.</p>}
      {error && (
        <p role="alert" className="font-semibold text-ink">
          {error}
        </p>
      )}
    </section>
  )
}
