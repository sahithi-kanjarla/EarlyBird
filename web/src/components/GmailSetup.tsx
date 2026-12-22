import { Mail } from 'lucide-react'
import { useState } from 'react'
import { checkLink, fetchEvents, readLink, saveLink, type GmailLink } from '../lib/inbox'
import { Card, CardHeader } from './ui'

/** Paste the Apps Script link; test it; remove it. The link stays in this browser. */
export function GmailSetup({ onLinked }: { onLinked: () => void }) {
  const [link, setLink] = useState<GmailLink | null>(readLink)
  const [url, setUrl] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const connect = async () => {
    const bad = checkLink(url)
    if (bad) return setMsg(bad)
    setBusy(true)
    setMsg('')
    try {
      const data = await fetchEvents(url.trim())
      const l = { url: url.trim(), checked_at: new Date().toISOString(), scanned_at: data.scanned_at, version: data.version }
      saveLink(l)
      setLink(l)
      setUrl('')
      setMsg(`Connected. ${data.events.length} hiring emails found so far.`)
      onLinked()
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader title="Gmail tracking" sub="Your own Google script reads hiring emails and moves your tracker cards." />
      <div className="space-y-3 px-5 pb-5 text-sm text-ink-2">
        {link ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-medium text-ink">
              <Mail className="size-4" aria-hidden /> Connected
            </span>
            <span className="text-muted">
              {link.scanned_at
                ? `Gmail last scanned ${new Date(link.scanned_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`
                : 'Not scanned yet'}
              {link.error ? ` · ${link.error}` : ''}
            </span>
            <button
              type="button"
              onClick={() => {
                saveLink(null)
                setLink(null)
                setMsg('Removed from this browser. The script keeps running in Google until you delete its timer there.')
              }}
              className="text-[13px] font-medium text-muted hover:text-ink"
            >
              Remove
            </button>
          </div>
        ) : (
          <>
            <ol className="list-decimal space-y-0.5 pl-5">
              <li>
                Open script.google.com, start a new project, and paste <code className="rounded bg-subtle px-1">gmail/JobScoop.gs</code> from this repo.
              </li>
              <li>
                Run <b>setup</b> once and allow access to Gmail.
              </li>
              <li>Deploy → New deployment → Web app: execute as Me, access Anyone.</li>
              <li>
                Run <b>showLink</b> and paste the link here.
              </li>
            </ol>
            <p className="text-xs text-muted">
              It runs in your Google account every 2 hours. It keeps only company, role, stage, date and a link to each email, never the text. It also lists the jobs in your job alert emails, on the From your alerts page. The link has a
              secret in it: keep it private. Details: docs/gmail.md.
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/…/exec?token=…"
                aria-label="Gmail script link"
                className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-[13px]"
              />
              <button
                type="button"
                disabled={busy || !url}
                onClick={connect}
                className="h-9 rounded-lg bg-brand px-3.5 text-[13px] font-semibold text-white disabled:opacity-50"
              >
                {busy ? 'Checking…' : 'Connect'}
              </button>
            </div>
          </>
        )}
        {msg && (
          <p role="status" className="text-[13px] text-muted">
            {msg}
          </p>
        )}
      </div>
    </Card>
  )
}
