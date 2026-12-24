import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { forgetMoved, keyWasMoved } from '../lib/aiKey'
import type { Sync } from '../lib/useSync'

const bar = 'fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-md items-center gap-3 rounded-xl border border-line bg-surface p-3 text-[13px] text-ink-2 shadow-pop'
const act = 'shrink-0 font-semibold text-ink underline underline-offset-2'

/** At most one small message at the bottom: an old key was moved, or Google needs a click. */
export function Notices({ sync, onProfile }: { sync: Sync; onProfile: boolean }) {
  const [moved, setMoved] = useState(keyWasMoved)
  const [hidden, setHidden] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const reload = () => setMoved(keyWasMoved())
    window.addEventListener('jobscoop:ai', reload)
    return () => window.removeEventListener('jobscoop:ai', reload)
  }, [])
  if (moved && !onProfile) {
    return (
      <div role="status" className={bar}>
        <span className="flex-1">Your AI key is no longer stored in plain text. It is forgotten when you close this tab, unless you lock it with a passphrase.</span>
        <a href="#/profile?ai" className={act}>
          Open
        </a>
        <button type="button" aria-label="Hide" onClick={forgetMoved} className="grid size-8 place-items-center">
          <X className="size-4" aria-hidden />
        </button>
      </div>
    )
  }
  if ((sync.state === 'paused' || sync.state === 'emptied') && !hidden && !onProfile) {
    return (
      <div role="status" className={bar}>
        <span className="flex-1">{error || (sync.state === 'paused' ? 'Saving to your Drive is paused.' : sync.error)}</span>
        {sync.state === 'paused' ? (
          <button type="button" onClick={() => void sync.resume().catch((e: Error) => setError(e.message))} className={act}>
            Continue
          </button>
        ) : (
          <a href="#/profile" className={act}>
            Open
          </a>
        )}
        <button type="button" aria-label="Hide" onClick={() => setHidden(true)} className="grid size-8 place-items-center">
          <X className="size-4" aria-hidden />
        </button>
      </div>
    )
  }
  return null
}
