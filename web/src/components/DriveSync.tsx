import { Cloud, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { loadGoogle } from '../lib/google'
import type { Sync } from '../lib/useSync'
import { Card } from './ui'

const main = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-ink px-4 text-sm font-semibold text-white hover:bg-[#27272a] disabled:opacity-50'
const quiet = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line px-4 text-sm font-semibold text-ink hover:bg-subtle disabled:opacity-50'
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })

/** Optional: keep the person's data in their own Google Drive. Not shown when the site has no
 *  Google client ID. Google's code is loaded only after the first click. */
export function DriveSync({ sync }: { sync: Sync }) {
  const [step, setStep] = useState<'closed' | 'explain' | 'choose'>('closed')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!sync.offered) return null
  const run = async (what: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await what()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const { state } = sync
  const on = state !== 'off'
  return (
    <Card className="p-4 sm:p-6">
      <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
        <Cloud className="size-5 shrink-0" aria-hidden /> {on ? 'Saved in your Google Drive' : 'Use JobScoop on your phone and laptop'}
      </h2>

      {!on && step !== 'choose' && (
        <>
          <p className="mt-1 text-sm text-ink-2">Optional. Sign in with Google and your data is kept in your own Drive, so it is there on every device. JobScoop works the same without it.</p>
          {step === 'closed' ? (
            <button
              type="button"
              onClick={() => {
                setStep('explain')
                void loadGoogle().catch((e: Error) => setError(e.message))
              }}
              className={`${quiet} mt-4`}
            >
              Set it up
            </button>
          ) : (
            <div className="mt-4 space-y-3 rounded-lg border border-line p-3 text-sm text-ink-2 sm:p-4">
              <ul className="list-disc space-y-1 pl-5">
                <li>Kept there: your profile, resume facts, email and phone, saved jobs, tracker, and the resumes and job descriptions you saved.</li>
                <li>Never kept there: your AI key and your Gmail link.</li>
                <li>JobScoop can open only its own hidden folder, not your other files. The people who run this site cannot see it.</li>
                <li>What is in this browser now is added to the Google account you choose.</li>
              </ul>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => void run(async () => setStep((await sync.signIn()) === 'choose' ? 'choose' : 'closed'))} className={main}>
                  {busy && <Loader2 className="size-4 animate-spin" aria-hidden />} Continue with Google
                </button>
                <button type="button" disabled={busy} onClick={() => setStep('closed')} className={quiet}>
                  Not now
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {!on && step === 'choose' && (
        <div className="mt-2 space-y-3 text-sm text-ink-2">
          <p>
            <b className="text-ink">This browser already has JobScoop data.</b> Is it yours, and should it go into that Google account?
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <button type="button" disabled={busy} onClick={() => void run(async () => (await sync.choose('join'), setStep('closed')))} className={main}>
              Yes, put both together
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => confirm('Delete ALL JobScoop data in this browser, also the AI key and Gmail link, and use only what is in that Google account?') && void run(async () => (await sync.choose('drive'), setStep('closed')))}
              className={quiet}
            >
              No, use only the Google copy
            </button>
            <button type="button" disabled={busy} onClick={() => void run(async () => (await sync.choose('cancel'), setStep('closed')))} className={quiet}>
              Cancel
            </button>
          </div>
          <p className="text-[13px] text-muted">On a shared computer, if the data here belongs to someone else and they still need it, choose Cancel.</p>
        </div>
      )}

      {on && (
        <div className="mt-1 space-y-3 text-sm text-ink-2">
          <p role="status">
            {state === 'busy' ? 'Saving…' : state === 'paused' ? 'Paused. Google asks you to continue about once an hour. Your changes are safe in this browser.' : state === 'idle' ? (sync.at ? `Last saved ${when(sync.at)}.` : 'On.') : sync.error}
          </p>
          <div className="flex flex-wrap gap-2">
            {state === 'paused' || state === 'emptied' ? (
              <button type="button" disabled={busy} onClick={() => void run(sync.resume)} className={main}>
                {state === 'emptied' ? 'Save a new copy' : 'Continue'}
              </button>
            ) : (
              <button type="button" disabled={busy || state === 'busy'} onClick={sync.syncNow} className={quiet}>
                Save now
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => void run(sync.signOut)} className={quiet}>
              Sign out
            </button>
          </div>
          <p className="text-[13px] text-muted">After signing out, your data stays in this browser and in your Drive. On a shared computer, also use Delete everything from this browser below.</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => confirm('Delete the JobScoop copy from your Google Drive and disconnect Google? The data in this browser stays.') && void run(sync.deleteCopy)}
            className="text-[13px] font-semibold underline underline-offset-2"
          >
            Delete the copy in my Drive
          </button>
        </div>
      )}

      {sync.conflicts.length > 0 && (
        <details open className="mt-4 rounded-lg border border-line-strong p-3 text-sm">
          <summary className="cursor-pointer font-semibold text-ink">Changed on two devices: {sync.conflicts.length}</summary>
          <p className="mt-1 text-[13px] text-muted">We kept one. Here is the other, in case you want it back.</p>
          <ul className="mt-2 space-y-2 text-[13px]">
            {sync.conflicts.map((c, i) => (
              <li key={i} className="break-words">
                <b className="text-ink">{c.what}</b>
                <br />
                Kept: {c.kept}
                <br />
                Other: {c.other}
              </li>
            ))}
          </ul>
          <button type="button" onClick={sync.dismissConflicts} className="mt-2 text-[13px] font-semibold underline underline-offset-2">
            Fine, hide this
          </button>
        </details>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm font-semibold text-ink">
          {error}
        </p>
      )}
    </Card>
  )
}
