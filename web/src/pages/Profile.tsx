import { AlertsSetup } from '../components/AlertsSetup'
import { GmailSetup } from '../components/GmailSetup'
import { Circle, CircleCheck, ClipboardPaste, Download, FileUp, RotateCcw, Trash2, Upload } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { PageHeader } from '../components/Page'
import { TagInput } from '../components/TagInput'
import { TailorSetup } from '../components/TailorSetup'
import { Card, CardHeader, Segmented } from '../components/ui'
import { loadBank, loadTemplate } from '../lib/byok'
import { cx } from '../lib/cx'
import { importFiles } from '../lib/importFiles'
import type { Learned } from '../lib/learn'
import { wantedDomains } from '../lib/match'
import { EMPTY_PROFILE, lakh, parsePay, profileToYaml, type Profile as P, type ProfileStore, type WatchItem } from '../lib/profile'
import { RULES } from '../lib/rules'

const field = 'h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm placeholder:text-faint focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none'

function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="text-[13px] font-semibold text-ink">{label}</div>
      {children}
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  )
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border border-line px-2.5 text-[13px] text-ink-2 has-checked:border-ink has-checked:bg-subtle has-checked:font-semibold">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-[#0a0a0a]" />
      {children}
    </label>
  )
}

function PayHint({ text }: { text: string }) {
  const inr = parsePay(text)
  if (!text) return <>Used only when a job states its pay.</>
  return inr ? <>Read as {lakh(inr)} a year.</> : <span className="text-fresh-ink">Couldn't read this. Try "7 LPA" or "$60k".</span>
}

const TYPES = [
  { id: 'full_time', label: 'Full-time' },
  { id: 'new_grad', label: 'New grad' },
  { id: 'internship', label: 'Internship' },
  { id: 'contract', label: 'Contract' },
]
const SCOPES = [
  { id: 'global', label: 'Remote worldwide' },
  { id: 'india', label: 'Remote in India' },
  { id: 'us_only', label: 'Remote, US only' },
]
type Stance = 'prefer' | 'accept' | 'reject'
const STANCES: { id: Stance; label: string }[] = [
  { id: 'prefer', label: 'Prefer' },
  { id: 'accept', label: 'OK' },
  { id: 'reject', label: 'Never' },
]
const COMPANY_TYPES = ['service', 'it_outsourcing', 'consulting', 'agency', 'staffing']

function stanceOf(p: P, scope: string): Stance {
  if (p.remote.reject.includes(scope)) return 'reject'
  if (p.remote.prefer.includes(scope)) return 'prefer'
  return 'accept'
}

function setStance(p: P, scope: string, s: Stance): P['remote'] {
  const order = SCOPES.map((x) => x.id)
  const without = (l: string[]) => l.filter((x) => x !== scope)
  const sorted = (l: string[]) => [...l].sort((a, b) => order.indexOf(a) - order.indexOf(b))
  const prefer = s === 'prefer' ? sorted([...without(p.remote.prefer), scope]) : without(p.remote.prefer)
  const reject = s === 'reject' ? sorted([...without(p.remote.reject), scope]) : without(p.remote.reject)
  const accept = s === 'reject' ? without(p.remote.accept) : sorted([...without(p.remote.accept), scope])
  return { prefer, accept, reject }
}

function ImportCard({ onImport, profile }: { onImport: (p: P, notes: string[]) => void; profile: P | null }) {
  const [paste, setPaste] = useState(false)
  const [text, setText] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const file = useRef<HTMLInputElement>(null)

  const [have, setHave] = useState(() => ({ bank: !!loadBank(), template: !!loadTemplate() }))

  const load = async (files: { name: string; text: () => Promise<string> }[]) => {
    const { got, errors } = await importFiles(files)
    if (got.profile) onImport(got.profile, [])
    setHave({ bank: !!loadBank(), template: !!loadTemplate() })
    if (got.bank || got.template) window.dispatchEvent(new Event('jobscoop:tailor-files'))
    const ok = got.notes.length ? `Imported ${got.notes.join(', ')}.` : ''
    setMsg({ ok: !errors.length, text: [ok, ...errors.map((e) => `Couldn't use ${e}`)].filter(Boolean).join(' ') })
    if (!errors.length) {
      setPaste(false)
      setText('')
    }
  }
  const exportYaml = async () => {
    if (!profile) return
    const blob = new Blob([await profileToYaml(profile)], { type: 'text/yaml' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'profile.yaml'
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const btn = 'inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-semibold text-ink-2 hover:bg-subtle'
  return (
    <Card>
      <CardHeader title="Set up once: import your files" sub="Choose all three together. They stay in this browser and are never uploaded." />
      <ul className="grid gap-2 px-5 pb-4 sm:grid-cols-3">
        {[
          { file: 'profile.yaml', what: 'your preferences, to rank jobs', done: !!profile },
          { file: 'projects.yaml', what: 'your projects and experience', done: have.bank },
          { file: 'resume-template.tex', what: 'your resume layout', done: have.template },
        ].map((x) => (
          <li key={x.file} className="flex items-start gap-2.5 rounded-lg border border-line px-3 py-2.5">
            {x.done ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-ink" aria-label="Added" /> : <Circle className="mt-0.5 size-4 shrink-0 text-faint" aria-label="Not added yet" />}
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-semibold text-ink">{x.file}</span>
              <span className="block text-xs text-muted">{x.what}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="px-5 pb-4 text-[13px] text-muted">
        {profile && have.bank && have.template ? 'All set. Open any job and press Tailor.' : 'With all three, the Tailor button works on every job, with no AI key. No profile.yaml? Fill in the form below instead.'}
      </p>
      <div className="flex flex-wrap gap-2 px-5 pb-4">
        <button type="button" onClick={() => file.current?.click()} className={cx(btn, 'border-ink bg-ink text-white hover:bg-[#27272a]')}>
          <FileUp className="size-4" aria-hidden /> Import files
        </button>
        <input
          ref={file}
          type="file"
          multiple
          accept=".yaml,.yml,.tex,text/yaml,text/plain"
          className="hidden"
          aria-label="Your files"
          onChange={async (e) => {
            const files = [...(e.target.files ?? [])]
            if (files.length) await load(files)
            e.target.value = ''
          }}
        />
        <button type="button" onClick={() => setPaste((v) => !v)} aria-expanded={paste} className={btn}>
          <ClipboardPaste className="size-4" aria-hidden /> Paste instead
        </button>
        <button type="button" onClick={exportYaml} disabled={!profile} className={cx(btn, 'disabled:opacity-40')}>
          <Download className="size-4" aria-hidden /> Export profile.yaml
        </button>
      </div>
      {paste && (
        <div className="space-y-2 px-5 pb-4">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            aria-label="File contents"
            placeholder={'name: ...\nroles:\n  primary: [Software Engineer]'}
            className="w-full rounded-lg border border-line bg-surface p-3 font-mono text-[13px] focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none"
          />
          <button type="button" onClick={() => load([{ name: 'Pasted text', text: async () => text }])} disabled={!text.trim()} className={cx(btn, 'disabled:opacity-40')}>
            <Upload className="size-4" aria-hidden /> Use this
          </button>
        </div>
      )}
      {msg && (
        <p role="status" className={cx('border-t border-line px-5 py-3 text-[13px]', msg.ok ? 'text-ink-2' : 'text-fresh-ink font-semibold')}>
          {msg.text}
        </p>
      )}
    </Card>
  )
}

function Watchlist({ value, onChange }: { value: WatchItem[]; onChange: (v: WatchItem[]) => void }) {
  const set = (i: number, patch: Partial<WatchItem>) => onChange(value.map((w, j) => (j === i ? { ...w, ...patch } : w)))
  return (
    <div className="space-y-2">
      {value.map((w, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
          <input value={w.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Company" aria-label="Company name" className={field} />
          <input value={w.careers_url ?? ''} onChange={(e) => set(i, { careers_url: e.target.value })} placeholder="Careers page link" aria-label="Careers page link" className={field} />
          <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={`Remove ${w.name || 'company'}`} className="grid size-10 place-items-center rounded-lg border border-line text-muted hover:bg-subtle">
            <Trash2 className="size-4" />
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...value, { name: '', careers_url: '' }])} className="text-[13px] font-semibold text-ink hover:underline">
        + Add a company
      </button>
    </div>
  )
}

export function Profile({ store, learned }: { store: ProfileStore; learned: Learned }) {
  const p = store.profile ?? EMPTY_PROFILE
  const [notes, setNotes] = useState<string[]>([])
  const save = (patch: Partial<P>) => store.save({ ...p, ...patch })
  const nested = <K extends 'locations' | 'roles' | 'dealbreakers' | 'company_preferences'>(k: K, patch: Partial<P[K]>) => save({ [k]: { ...p[k], ...patch } } as Partial<P>)
  const reloc = p.locations.open_to_relocate
  const domains = wantedDomains(p)
  const learnedCount = Object.keys(learned.weights).length

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profile"
        sub="Your preferences rank every job: hard filters first, then a score with reasons. Saved in this browser only; no sign-up."
        actions={
          store.profile && (
            <button type="button" onClick={() => confirm('Clear your profile from this browser?') && store.clear()} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-semibold text-muted hover:bg-subtle hover:text-ink">
              <Trash2 className="size-4" aria-hidden /> Clear
            </button>
          )
        }
      />
      <ImportCard
        profile={store.profile}
        onImport={(np, n) => {
          store.save(np)
          setNotes(n)
        }}
      />
      {notes.length > 0 && <p className="text-[13px] text-muted">{notes.join(' · ')}</p>}

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="About you" />
          <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
            <Field label="Name">
              <input value={p.name} onChange={(e) => save({ name: e.target.value })} className={field} />
            </Field>
            <Field label="Home city">
              <input value={p.home_city} onChange={(e) => save({ home_city: e.target.value })} className={field} />
            </Field>
            <Field label="Degree">
              <input value={p.degree} onChange={(e) => save({ degree: e.target.value })} className={field} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Graduation year">
                <input inputMode="numeric" value={p.grad_year ?? ''} onChange={(e) => save({ grad_year: e.target.value ? Number(e.target.value) || null : null })} className={field} />
              </Field>
              <Field label="CGPA">
                <input value={p.cgpa} onChange={(e) => save({ cgpa: e.target.value })} className={field} />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Skills" hint="Plain names. Matching compares them with the skills each post mentions.">
                <TagInput label="Skills" value={p.skills} onChange={(skills) => save({ skills })} placeholder="Python, React, SQL" />
              </Field>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Roles" />
          <div className="space-y-4 px-5 pb-5">
            <Field label="Primary roles">
              <TagInput label="Primary roles" value={p.roles.primary} onChange={(primary) => nested('roles', { primary })} placeholder="Backend Engineer" />
            </Field>
            <Field label="Also fine">
              <TagInput label="Also fine roles" value={p.roles.also_fine} onChange={(also_fine) => nested('roles', { also_fine })} placeholder="Solutions Engineer" />
            </Field>
            <Field label="Only if fresher-friendly" hint="Shown only when the post says freshers, new grads or 0 years are welcome.">
              <TagInput label="Roles only if fresher-friendly" value={p.roles.only_if_fresher_friendly} onChange={(only_if_fresher_friendly) => nested('roles', { only_if_fresher_friendly })} placeholder="Product Manager" />
            </Field>
            <Field label="Job types">
              <div className="flex flex-wrap gap-2">
                {TYPES.map((t) => (
                  <Check key={t.id} checked={p.types_wanted.includes(t.id)} onChange={(on) => save({ types_wanted: on ? [...p.types_wanted, t.id] : p.types_wanted.filter((x) => x !== t.id) })}>
                    {t.label}
                  </Check>
                ))}
              </div>
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="Where" />
          <div className="space-y-4 px-5 pb-5">
            <Field label="Preferred locations" hint='Add "Remote" to count remote jobs as local.'>
              <TagInput label="Preferred locations" value={p.locations.preferred} onChange={(preferred) => nested('locations', { preferred })} suggestions={['Remote', 'Bengaluru', 'Hyderabad', 'Pune']} />
            </Field>
            <Field label="Relocate">
              <Segmented
                label="Relocate"
                value={reloc === true ? 'yes' : Array.isArray(reloc) && reloc.length ? 'some' : 'no'}
                options={[
                  { id: 'no', label: 'No' },
                  { id: 'some', label: 'Within…' },
                  { id: 'yes', label: 'Anywhere' },
                ]}
                onChange={(v) => nested('locations', { open_to_relocate: v === 'yes' ? true : v === 'some' ? ['India'] : false })}
              />
              {Array.isArray(reloc) && reloc.length > 0 && (
                <div className="mt-2">
                  <TagInput label="Places you would move to" value={reloc} onChange={(v) => nested('locations', { open_to_relocate: v.length ? v : false })} />
                </div>
              )}
            </Field>
            {reloc !== false && (
              <Field label="Move only if pay is at least" hint={<PayHint text={p.locations.relocate_if_pay_at_least} />}>
                <input value={p.locations.relocate_if_pay_at_least} onChange={(e) => nested('locations', { relocate_if_pay_at_least: e.target.value })} placeholder="10 LPA" className={field} />
              </Field>
            )}
            <Field label="Remote jobs" hint='"US remote" usually means US residents only.'>
              <div className="space-y-2">
                {SCOPES.map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-3">
                    <span className="text-sm text-ink-2">{s.label}</span>
                    <Segmented label={s.label} value={stanceOf(p, s.id)} options={STANCES} onChange={(v) => save({ remote: setStance(p, s.id, v) })} />
                  </div>
                ))}
              </div>
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="Pay" />
          <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
            <Field label="Pay floor" hint={<PayHint text={p.pay_floor} />}>
              <input value={p.pay_floor} onChange={(e) => save({ pay_floor: e.target.value })} placeholder="7 LPA" className={field} />
            </Field>
            <Field label='"Great" pay' hint={<PayHint text={p.pay_great} />}>
              <input value={p.pay_great} onChange={(e) => save({ pay_great: e.target.value })} placeholder="10 LPA" className={field} />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="Companies" />
          <div className="space-y-4 px-5 pb-5">
            <Check checked={p.company_preferences.product_only} onChange={(product_only) => nested('company_preferences', { product_only })}>
              Product companies only
            </Check>
            <Field label="Stage preference">
              <TagInput label="Stage preference" value={p.company_preferences.stage_preference} onChange={(stage_preference) => nested('company_preferences', { stage_preference })} suggestions={['pre_seed', 'seed', 'series_a', 'series_b', 'series_c']} />
            </Field>
            <Field label="Funding signals">
              <TagInput label="Funding signals" value={p.company_preferences.funding_signal} onChange={(funding_signal) => nested('company_preferences', { funding_signal })} placeholder="recently funded" />
            </Field>
            <Field label="Best-fit domains" hint={domains.length ? `Read as: ${domains.map((d) => RULES.domains[d].label).join(', ')}` : 'For example: developer tools, fintech, AI-native.'}>
              <TagInput label="Best-fit domains" value={p.company_preferences.best_fit_domains} onChange={(best_fit_domains) => nested('company_preferences', { best_fit_domains })} />
            </Field>
            <Field label="Push down" hint='"big tech" or "hyped" lowers famous companies.'>
              <TagInput label="Push down" value={p.company_preferences.push_down} onChange={(push_down) => nested('company_preferences', { push_down })} />
            </Field>
            <Field label="Never show as hidden startups">
              <TagInput label="Never show as hidden" value={p.company_preferences.skip_as_hidden} onChange={(skip_as_hidden) => nested('company_preferences', { skip_as_hidden })} />
            </Field>
            <Field label="Must-have companies (watchlist)" hint="Ranked up here. The pipeline also checks them every run when they are in profile/profile.yaml.">
              <Watchlist value={p.watchlist} onChange={(watchlist) => save({ watchlist })} />
            </Field>
            <Field label="Incubators to track">
              <TagInput label="Incubators to track" value={p.incubators_to_track} onChange={(incubators_to_track) => save({ incubators_to_track })} suggestions={['T-Hub', 'T-Works', 'WE Hub']} />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="Dealbreakers" />
          <div className="space-y-4 px-5 pb-5">
            <Field label="Company types to skip">
              <div className="flex flex-wrap gap-2">
                {COMPANY_TYPES.map((t) => (
                  <Check key={t} checked={p.dealbreakers.company_type.includes(t)} onChange={(on) => nested('dealbreakers', { company_type: on ? [...p.dealbreakers.company_type, t] : p.dealbreakers.company_type.filter((x) => x !== t) })}>
                    {t.replace('_', ' ')}
                  </Check>
                ))}
              </div>
            </Field>
            <Field label="Role keywords to skip" hint='"customer support", "no-growth roles" and "roles AI will soon automate" are understood.'>
              <TagInput label="Role keywords to skip" value={p.dealbreakers.role_keywords} onChange={(role_keywords) => nested('dealbreakers', { role_keywords })} />
            </Field>
            <Field label="Skip these roles when they ask for experience">
              <TagInput label="Roles that must not ask for experience" value={p.dealbreakers.experience_required_for} onChange={(experience_required_for) => nested('dealbreakers', { experience_required_for })} suggestions={['Product Manager', 'GTM']} />
            </Field>
          </div>
        </Card>
      </div>

      <TailorSetup />
      <AlertsSetup />
      <GmailSetup onLinked={() => window.dispatchEvent(new Event('jobscoop:gmail'))} />

      <Card className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <p className="text-sm text-muted">
          Learning: {learnedCount ? `${learnedCount} signals from what you saved and hid nudge similar jobs up or down.` : 'save and hide jobs and similar ones move up or down.'}
        </p>
        {learnedCount > 0 && (
          <button type="button" onClick={learned.reset} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink">
            <RotateCcw className="size-3.5" aria-hidden /> Forget what it learned
          </button>
        )}
      </Card>
    </div>
  )
}
