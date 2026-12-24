import { ChevronDown, Lock } from 'lucide-react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { BROWSER_AI, forgetLocked, forgetMoved, isLockedKey, keyWasMoved, loadSettings, lockedFor, lockKey, MIN_PASSPHRASE, saveSettings, unlockKey, useBrowserAi as chooseBrowserAi } from '../lib/aiKey'
import { browserAiState, prepareBrowserAi, type BrowserAiState } from '../lib/browserAi'
import { AI_PROVIDERS } from '../lib/config'
import { connectUrl } from '../lib/openRouter'

const field = 'min-h-10 w-full rounded-lg border border-line bg-surface px-3 text-base sm:text-sm'
const main = 'inline-flex min-h-10 items-center rounded-lg bg-ink px-4 text-sm font-semibold text-white hover:bg-[#27272a] disabled:opacity-50'
const quiet = 'inline-flex min-h-10 items-center rounded-lg border border-line px-4 text-sm font-semibold text-ink hover:bg-subtle disabled:opacity-50'

const nameOf = (baseUrl: string) => AI_PROVIDERS.find((p) => p.baseUrl === baseUrl)?.label ?? baseUrl.replace(/^https?:\/\//, '').split('/')[0]

function Passphrase({ label, button, onDone, repeat }: { label: string; button: string; onDone: (p: string) => Promise<void>; repeat?: boolean }) {
  const [p, setP] = useState('')
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const go = async (e: FormEvent) => {
    e.preventDefault()
    if (repeat && p !== q) return setError('The two are not the same.')
    setBusy(true)
    setError('')
    try {
      await onDone(p)
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={(e) => void go(e)} className="space-y-2">
      <label className="block space-y-1 text-[13px] font-medium text-ink-2">
        <span>{label}</span>
        <input type="password" autoComplete={repeat ? 'new-password' : 'current-password'} value={p} onChange={(e) => setP(e.target.value)} className={field} />
      </label>
      {repeat && (
        <label className="block space-y-1 text-[13px] font-medium text-ink-2">
          <span>The same passphrase again</span>
          <input type="password" autoComplete="new-password" value={q} onChange={(e) => setQ(e.target.value)} className={field} />
        </label>
      )}
      <button type="submit" disabled={busy || !p} className={quiet}>
        {busy ? 'One moment…' : button}
      </button>
      {error && (
        <p role="alert" className="text-[13px] font-semibold text-ink">
          {error}
        </p>
      )}
    </form>
  )
}

function Option({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2 rounded-lg border border-line p-3 sm:p-4">
      <h3 className="font-semibold text-ink">{title}</h3>
      {children}
    </div>
  )
}

/** Optional AI, easiest first: none, the browser's own, connect OpenRouter, paste a key. */
export function AiSetup() {
  const [settings, setSettings] = useState(loadSettings)
  const [locked, setLocked] = useState(lockedFor)
  const [moved, setMoved] = useState(keyWasMoved)
  const [fromLock, setFromLock] = useState(isLockedKey)
  const [browser, setBrowser] = useState<BrowserAiState>('unavailable')
  const [msg, setMsg] = useState('')
  const [remember, setRemember] = useState(false)
  const [paste, setPaste] = useState({ baseUrl: AI_PROVIDERS[0].baseUrl, model: AI_PROVIDERS[0].model, apiKey: '' })
  useEffect(() => {
    void browserAiState().then(setBrowser)
    const reload = () => {
      setSettings(loadSettings())
      setLocked(lockedFor())
      setMoved(keyWasMoved())
      setFromLock(isLockedKey())
    }
    window.addEventListener('jobscoop:ai', reload)
    return () => window.removeEventListener('jobscoop:ai', reload)
  }, [])

  const own = settings?.baseUrl === BROWSER_AI
  const startBrowser = async () => {
    setMsg('Getting it ready. The first time this can take several minutes.')
    try {
      await prepareBrowserAi((share) => setMsg(`Downloading: ${Math.round(share * 100)}%`))
      chooseBrowserAi(true)
      setBrowser('available')
      setMsg('Ready. It runs on this computer and sends nothing.')
    } catch (e) {
      setMsg(`It did not start: ${(e as Error).message}`)
    }
  }

  return (
    <div className="space-y-4 px-4 pb-5 text-sm text-ink-2 sm:px-5">
      <p>
        Everything on JobScoop works <b className="text-ink">without AI</b>. AI can reword your points in a job's own terms. Every line is still checked against your facts.
      </p>

      {settings && (
        <div className="space-y-3 rounded-lg border border-ink p-3 sm:p-4">
          <p className="font-semibold text-ink">{own ? 'AI is on: the one in this browser' : `AI is on: ${nameOf(settings.baseUrl)}`}</p>
          {!own && (
            <>
              <p className="text-[13px]">{fromLock ? 'The key is open in this tab. It locks again when you close the tab.' : 'The key is kept only until you close this tab.'} On a shared computer, also press {fromLock ? 'Lock now' : 'Remove the key'}, because some browsers bring back a closed tab. When you use AI, the job text and your resume facts go to {nameOf(settings.baseUrl)}.</p>
              {moved && <p className="text-[13px] font-semibold text-ink">An older JobScoop kept this key without a lock, so another page on this address could have read it. The safest is to delete it at {nameOf(settings.baseUrl)} and make a new one.</p>}
              {!fromLock &&
                (remember ? (
                  <Passphrase
                    repeat
                    label={`Choose a passphrase (${MIN_PASSPHRASE} characters or more)`}
                    button="Lock and remember"
                    onDone={async (p) => {
                      await lockKey(settings, p)
                      setRemember(false)
                    }}
                  />
                ) : (
                  <button type="button" onClick={() => setRemember(true)} className={quiet}>
                    <Lock className="mr-2 size-4" aria-hidden /> Remember it with a passphrase{locked ? ', instead of the old one' : ''}
                  </button>
                ))}
            </>
          )}
          <button
            type="button"
            onClick={() => {
              if (own) chooseBrowserAi(false)
              else {
                saveSettings(null)
                forgetMoved()
              }
            }}
            className={quiet}
          >
            {own ? 'Turn off' : fromLock ? 'Lock now' : 'Remove the key'}
          </button>
        </div>
      )}

      {locked && (
        <Option title={settings ? 'A key is remembered here' : 'Your AI key is locked'}>
          {!fromLock && <Passphrase label={`Passphrase for ${nameOf(locked)}`} button="Unlock for this tab" onDone={unlockKey} />}
          <button type="button" onClick={() => confirm('Forget the remembered key?') && forgetLocked()} className="text-[13px] font-semibold underline underline-offset-2">
            Forget it {settings ? '' : '(also if you lost the passphrase)'}
          </button>
        </Option>
      )}

      {(!settings || own) && (
        <>
          {!own && browser !== 'unavailable' && (
            <Option title="Use the AI in your browser">
              <p className="text-[13px]">Free, no account, and nothing leaves this computer. {browser !== 'available' && 'Your browser first downloads a large file (several GB).'}</p>
              <button type="button" onClick={() => void startBrowser()} className={main}>
                {browser === 'available' ? 'Turn on' : 'Download and turn on'}
              </button>
            </Option>
          )}
          <Option title="Connect a free AI account">
            <p className="text-[13px]">You sign in at OpenRouter and press Authorize. No card, and no key to copy. Free models allow about 50 requests a day, and their makers may keep what you send, so leave out anything private.</p>
            <button type="button" onClick={() => void connectUrl(window.location.href).then((u) => window.location.assign(u))} className={own || browser !== 'unavailable' ? quiet : main}>
              Connect OpenRouter
            </button>
          </Option>
          <details className="group rounded-lg border border-line">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-3 font-semibold text-ink sm:px-4 [&::-webkit-details-marker]:hidden">
              Advanced: paste a key <ChevronDown className="size-4 text-faint group-open:rotate-180" aria-hidden />
            </summary>
            <form
              className="space-y-3 border-t border-line p-3 sm:p-4"
              onSubmit={(e) => {
                e.preventDefault()
                saveSettings({ ...paste, apiKey: paste.apiKey.trim() })
                setPaste({ ...paste, apiKey: '' })
                setMsg('')
              }}
            >
              <label className="block space-y-1 text-[13px] font-medium">
                <span>AI service</span>
                <select
                  value={paste.baseUrl}
                  onChange={(e) => {
                    const p = AI_PROVIDERS.find((x) => x.baseUrl === e.target.value)!
                    setPaste({ ...paste, baseUrl: p.baseUrl, model: p.model })
                  }}
                  className={field}
                >
                  {AI_PROVIDERS.map((p) => (
                    <option key={p.baseUrl} value={p.baseUrl}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 text-[13px] font-medium">
                <span>Model</span>
                <input value={paste.model} onChange={(e) => setPaste({ ...paste, model: e.target.value })} className={field} />
              </label>
              <label className="block space-y-1 text-[13px] font-medium">
                <span>API key</span>
                <input type="password" autoComplete="off" value={paste.apiKey} onChange={(e) => setPaste({ ...paste, apiKey: e.target.value })} className={field} />
              </label>
              <p className="text-[13px] text-muted">Use a free key with no card behind it. It is sent only to the service you pick and forgotten when you close this tab.</p>
              <button type="submit" disabled={!paste.apiKey.trim() || !paste.model.trim()} className={quiet}>
                Use this key
              </button>
            </form>
          </details>
        </>
      )}
      {msg && (
        <p role="status" className="text-[13px] font-semibold text-ink">
          {msg}
        </p>
      )}
    </div>
  )
}
