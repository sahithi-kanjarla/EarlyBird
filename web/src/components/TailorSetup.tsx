import { Circle, CircleCheck, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { clearBank, loadBank, loadSettings, loadTemplate, PROVIDERS, saveSettings, saveTemplate, type ByokSettings } from '../lib/byok'
import { Card, CardHeader } from './ui'

function Added({ ok, label, onRemove }: { ok: boolean; label: string; onRemove: () => void }) {
  return (
    <li className="flex items-center gap-2 text-ink-2">
      {ok ? <CircleCheck className="size-4 text-ink" aria-hidden /> : <Circle className="size-4 text-faint" aria-hidden />}
      <span>{label}</span>
      {ok && (
        <button type="button" aria-label={`Remove ${label.split(':')[0]}`} onClick={onRemove} className="grid size-7 place-items-center rounded text-muted hover:bg-subtle hover:text-ink">
          <Trash2 className="size-3.5" aria-hidden />
        </button>
      )}
    </li>
  )
}

/** What the Tailor button uses on the public site, and the optional AI key. Files are
 *  imported just above it on the Profile page. Everything stays in this browser's storage. */
export function TailorSetup() {
  const [bank, setBank] = useState(loadBank)
  const [template, setTemplate] = useState(loadTemplate)
  const [settings, setSettings] = useState<ByokSettings>(loadSettings() ?? { ...PROVIDERS[0], apiKey: '' })
  const [msg, setMsg] = useState('')
  const entries = (bank?.projects?.length ?? 0) + (bank?.experience?.length ?? 0)
  useEffect(() => {
    const reload = () => {
      setBank(loadBank())
      setTemplate(loadTemplate())
    }
    window.addEventListener('jobscoop:tailor-files', reload)
    return () => window.removeEventListener('jobscoop:tailor-files', reload)
  }, [])

  return (
    <Card>
      <CardHeader title="Resume tailoring" sub="Tailor and apply uses these on any job. Import the files above." />
      <div className="space-y-4 px-5 pb-5 text-sm">
        <ul className="space-y-1.5">
          <Added ok={!!bank} label={bank ? `projects.yaml: ${entries} entries` : 'projects.yaml: not added yet (needed)'} onRemove={() => (clearBank(), setBank(null))} />
          <Added ok={!!template} label={template ? 'resume-template.tex: saved' : 'resume-template.tex: optional, for the LaTeX look'} onRemove={() => (saveTemplate(null), setTemplate(null))} />
        </ul>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-line p-3">
            <p className="font-semibold text-ink">Without an AI key</p>
            <p className="mt-1 text-[13px] text-muted">Tailor picks your best projects and bullets for the job, puts the skills it names first, fits one page, lists what you're missing and drafts a cover letter, email and note. Your wording stays as it is.</p>
          </div>
          <div className="rounded-lg border border-line p-3">
            <p className="font-semibold text-ink">What an AI key adds</p>
            <p className="mt-1 text-[13px] text-muted">It rewords your bullets in the job's own terms, writes a fresh summary and smoother letters. Every line is checked against your files, and any new number or skill is refused.</p>
          </div>
        </div>
        <p className="font-semibold text-ink">AI key (optional, free tiers work)</p>
        <div className="grid gap-2 sm:grid-cols-[160px_1fr]">
          <label htmlFor="byok-provider" className="pt-2 font-medium text-ink-2">
            AI provider
          </label>
          <select
            id="byok-provider"
            value={PROVIDERS.find((p) => p.baseUrl === settings.baseUrl)?.label ?? 'custom'}
            onChange={(e) => {
              const p = PROVIDERS.find((x) => x.label === e.target.value)
              if (p) setSettings({ ...settings, baseUrl: p.baseUrl, model: p.model })
            }}
            className="h-9 rounded-lg border border-line bg-surface px-2"
          >
            {PROVIDERS.map((p) => (
              <option key={p.label}>{p.label}</option>
            ))}
            <option value="custom">Other (OpenAI-compatible)</option>
          </select>
          <label htmlFor="byok-url" className="pt-2 font-medium text-ink-2">
            Base URL
          </label>
          <input id="byok-url" value={settings.baseUrl} onChange={(e) => setSettings({ ...settings, baseUrl: e.target.value })} className="h-9 rounded-lg border border-line bg-surface px-2" />
          <label htmlFor="byok-model" className="pt-2 font-medium text-ink-2">
            Model
          </label>
          <input id="byok-model" value={settings.model} onChange={(e) => setSettings({ ...settings, model: e.target.value })} className="h-9 rounded-lg border border-line bg-surface px-2" />
          <label htmlFor="byok-key" className="pt-2 font-medium text-ink-2">
            API key
          </label>
          <input id="byok-key" type="password" autoComplete="off" value={settings.apiKey} onChange={(e) => setSettings({ ...settings, apiKey: e.target.value })} placeholder="Kept in this browser only" className="h-9 rounded-lg border border-line bg-surface px-2" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              saveSettings(settings.apiKey ? settings : null)
              setMsg(settings.apiKey ? 'Saved in this browser.' : 'Key removed.')
            }}
            className="inline-flex h-9 items-center rounded-lg bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-[#27272a]"
          >
            Save key
          </button>
          <span className="text-xs text-muted">The key is sent only to the provider you pick. Anyone using this browser can read it, so use a free-tier key.</span>
        </div>
        {msg && <p role="status" className="text-sm text-ink-2">{msg}</p>}
      </div>
    </Card>
  )
}
