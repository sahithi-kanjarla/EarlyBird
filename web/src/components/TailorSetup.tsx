import { Check, Trash2, Upload } from 'lucide-react'
import { useState } from 'react'
import { clearBank, importBank, loadBank, loadSettings, loadTemplate, PROVIDERS, saveSettings, saveTemplate, type ByokSettings } from '../lib/byok'
import { splitTemplate } from '../lib/tailor'
import { Card, CardHeader } from './ui'

function FileButton({ label, accept, onFile }: { label: string; accept: string; onFile: (text: string) => void }) {
  return (
    <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium text-ink hover:bg-subtle">
      <Upload className="size-4" aria-hidden /> {label}
      <input type="file" accept={accept} aria-label={label} className="sr-only" onChange={(e) => e.target.files?.[0]?.text().then(onFile)} />
    </label>
  )
}

/** Project bank, resume template and an AI key for tailoring on the public site.
 *  All three stay in this browser's storage. */
export function TailorSetup() {
  const [bank, setBank] = useState(loadBank)
  const [template, setTemplate] = useState(loadTemplate)
  const [settings, setSettings] = useState<ByokSettings>(loadSettings() ?? { ...PROVIDERS[0], apiKey: '' })
  const [msg, setMsg] = useState('')
  const entries = (bank?.projects?.length ?? 0) + (bank?.experience?.length ?? 0)

  return (
    <Card>
      <CardHeader title="Resume tailoring" sub="For the Tailor button on any job. Your files and key stay in this browser." />
      <div className="space-y-4 px-5 pb-5 text-sm">
        <p className="text-muted">
          On your own computer you don't need any of this: run <code className="rounded bg-subtle px-1">uv run python -m pipeline serve</code> and Tailor uses your profile/ folder. On the public site, add the three things below.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <FileButton
            label="projects.yaml"
            accept=".yaml,.yml"
            onFile={(text) =>
              importBank(text)
                .then((b) => {
                  setBank(b)
                  setMsg('')
                })
                .catch((e: Error) => setMsg(e.message))
            }
          />
          {bank ? (
            <span className="inline-flex items-center gap-1 text-leaf">
              <Check className="size-4" aria-hidden /> {entries} entries
              <button type="button" aria-label="Remove projects.yaml" onClick={() => (clearBank(), setBank(null))} className="ml-1 text-muted hover:text-ink">
                <Trash2 className="size-3.5" aria-hidden />
              </button>
            </span>
          ) : (
            <span className="text-muted">your project bank (see profile.example/projects.yaml)</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FileButton
            label="resume-template.tex"
            accept=".tex"
            onFile={(text) => {
              try {
                splitTemplate(text)
                saveTemplate(text)
                setTemplate(text)
                setMsg('')
              } catch (e) {
                setMsg((e as Error).message)
              }
            }}
          />
          {template ? (
            <span className="inline-flex items-center gap-1 text-leaf">
              <Check className="size-4" aria-hidden /> template saved
              <button type="button" aria-label="Remove template" onClick={() => (saveTemplate(null), setTemplate(null))} className="ml-1 text-muted hover:text-ink">
                <Trash2 className="size-3.5" aria-hidden />
              </button>
            </span>
          ) : (
            <span className="text-muted">your LaTeX resume; only its sections are rewritten</span>
          )}
        </div>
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
