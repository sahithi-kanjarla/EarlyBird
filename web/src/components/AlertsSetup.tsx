import { Bell } from 'lucide-react'
import { useState } from 'react'
import { readPrefs, savePrefs, supported } from '../lib/notify'
import { Card, CardHeader } from './ui'

/** Browser notifications here; Telegram (works with the site closed) is set up in GitHub. */
export function AlertsSetup() {
  const [prefs, setPrefs] = useState(readPrefs)
  const [perm, setPerm] = useState(supported() ? Notification.permission : 'denied')
  const update = (p: typeof prefs) => {
    setPrefs(p)
    savePrefs(p)
  }
  return (
    <Card>
      <CardHeader title="Alerts" sub="Hear about strong new matches within about an hour." />
      <div className="space-y-4 px-5 pb-5 text-sm text-ink-2">
        <div>
          <p className="font-semibold text-ink">Telegram (works with this site closed)</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5">
            <li>In Telegram, message @BotFather, send /newbot, and copy the token.</li>
            <li>Send your new bot any message.</li>
            <li>
              Run <code className="rounded bg-subtle px-1">TELEGRAM_BOT_TOKEN=… uv run python -m pipeline alerts --setup</code> to get your chat id.
            </li>
            <li>In your GitHub repo, add secrets TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID and JOBSCOOP_PROFILE (the text of your profile.yaml).</li>
          </ol>
          <p className="mt-1 text-xs text-muted">
            The hourly run then sends one message with up to 5 jobs, silently at night (India time). Details: docs/alerts.md.
          </p>
        </div>
        <div>
          <p className="font-semibold text-ink">Browser notifications (while this site is open)</p>
          {supported() ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const p = perm === 'granted' ? 'granted' : await Notification.requestPermission()
                  setPerm(p)
                  update({
                    ...prefs,
                    enabled: p === 'granted' ? !prefs.enabled : false,
                  })
                }}
                aria-pressed={prefs.enabled && perm === 'granted'}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium text-ink hover:bg-subtle"
              >
                <Bell className="size-4" aria-hidden /> {prefs.enabled && perm === 'granted' ? 'On: turn off' : 'Turn on'}
              </button>
              <label htmlFor="notify-min" className="ml-2">
                Minimum match
              </label>
              <input
                id="notify-min"
                type="number"
                min={30}
                max={100}
                value={prefs.minScore}
                onChange={(e) => update({ ...prefs, minScore: Number(e.target.value) || 70 })}
                className="h-8 w-16 rounded-md border border-line bg-surface px-2"
              />
              <span>%</span>
              {perm === 'denied' && <span className="text-xs text-fresh-ink">Notifications are blocked for this site in your browser settings.</span>}
            </div>
          ) : (
            <p className="text-muted">This browser doesn't support notifications.</p>
          )}
        </div>
      </div>
    </Card>
  )
}
