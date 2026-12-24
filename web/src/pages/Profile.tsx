import { AlertsSetup } from '../components/AlertsSetup'
import { GmailSetup } from '../components/GmailSetup'
import { ChevronDown, Circle, CircleCheck, ClipboardPaste, Download, FileUp, RotateCcw, Trash2, Upload } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { PageHeader } from '../components/Page'
import { TagInput } from '../components/TagInput'
import { TailorSetup } from '../components/TailorSetup'
import { Card, CardHeader, Segmented } from '../components/ui'
import { loadBank, loadTemplate } from '../lib/byok'
import { cx } from '../lib/cx'
import { importFiles } from '../lib/importFiles'
import type { Learned } from '../lib/learn'
import { wantedDomains, wantsServiceOut } from '../lib/match'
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
/** Turn one kind of remote job on or off. */
function setScope(p: P, scope: string, on: boolean): P['remote'] {
  const without = (l: string[]) => l.filter((x) => x !== scope)
  if (on) return { prefer: p.remote.prefer, accept: [...without(p.remote.accept), scope], reject: without(p.remote.reject) }
  return { prefer: without(p.remote.prefer), accept: without(p.remote.accept), reject: [...without(p.remote.reject), scope] }
}

/** The switch stands for two fields of profile.yaml, so both follow it. */
function productOnly(p: P, on: boolean): Partial<P> {
  const others = p.dealbreakers.company_type.filter((t) => !RULES.serviceTypes.has(t))
  return {
    company_preferences: { ...p.company_preferences, product_only: on },
    dealbreakers: { ...p.dealbreakers, company_type: on ? [...others, 'service'] : others },
  }
}

/** A section that stays closed until you want it. */
function Fold({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <Card>
      <details className="group/fold">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-5 py-4 hover:bg-subtle/60 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block text-[15px] font-semibold text-ink">{title}</span>
            <span className="mt-0.5 block text-[13px] text-muted">{sub}</span>
          </span>
          <ChevronDown className="size-5 shrink-0 text-faint transition-transform group-open/fold:rotate-180" aria-hidden />
        </summary>
        <div className="border-t border-line pt-4 [&>section]:-mt-4 [&>section]:border-0 [&>section]:shadow-none">{children}</div>
      </details>
    </Card>
  )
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
      <CardHeader title="Have your files? Import them" sub="Or skip this and fill in the basics below. Files stay in this browser and are never uploaded." />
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
        {profile && have.bank && have.template ? 'All set. Open any job and press Tailor.' : 'With all three, the Tailor button also works on every job, with no AI key.'}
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
        sub="Tell us what you want and every job is ranked for you. Saved in this browser only; no sign-up."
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

      <Card>
        <CardHeader title="The basics" sub="Fill in what you can. Everything saves as you type." />
        <div className="grid gap-x-6 gap-y-5 px-5 pb-5 lg:grid-cols-2">
          <Field label="Roles you want" hint="Press Enter after each one.">
            <TagInput label="Roles you want" value={p.roles.primary} onChange={(primary) => nested('roles', { primary })} placeholder="Backend Engineer" />
          </Field>
          <Field label="Your skills" hint="Compared with the skills each job asks for.">
            <TagInput label="Skills" value={p.skills} onChange={(skills) => save({ skills })} placeholder="Python, React, SQL" />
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
          <Field label="Graduation year" hint="New and recent graduates don't see senior jobs or ones asking 3+ years.">
            <input inputMode="numeric" aria-label="Graduation year" value={p.grad_year ?? ''} onChange={(e) => save({ grad_year: e.target.value ? Number(e.target.value) || null : null })} placeholder="2026" className={field} />
          </Field>
          <Field label="Cities" hint='Add "Remote" if remote is as good as local for you.'>
            <TagInput label="Cities" value={p.locations.preferred} onChange={(preferred) => nested('locations', { preferred })} suggestions={['Remote', 'Bengaluru', 'Hyderabad', 'Pune']} />
          </Field>
          <Field label="Would you move to another city?">
            <Segmented
              label="Would you move to another city?"
              value={reloc === true ? 'yes' : Array.isArray(reloc) && reloc.length ? 'some' : 'no'}
              options={[
                { id: 'no', label: 'No' },
                { id: 'some', label: 'Within India' },
                { id: 'yes', label: 'Anywhere' },
              ]}
              onChange={(v) => nested('locations', { open_to_relocate: v === 'yes' ? true : v === 'some' ? ['India'] : false })}
            />
          </Field>
          <Field label="Remote jobs to show">
            <div className="flex flex-wrap gap-2">
              {SCOPES.map((s) => (
                <Check key={s.id} checked={!p.remote.reject.includes(s.id)} onChange={(on) => save({ remote: setScope(p, s.id, on) })}>
                  {s.label}
                </Check>
              ))}
            </div>
          </Field>
          <Field label="Lowest pay you'd take" hint={<PayHint text={p.pay_floor} />}>
            <input aria-label="Lowest pay you'd take" value={p.pay_floor} onChange={(e) => save({ pay_floor: e.target.value })} placeholder="7 LPA" className={field} />
          </Field>
          <Field label="Companies" hint="Keeps service companies out of your Overview and alerts. The Jobs page always has them, in their own section.">
            <Check checked={wantsServiceOut(p)} onChange={(on) => save(productOnly(p, on))}>
              Product companies only
            </Check>
          </Field>
        </div>
      </Card>

      <Fold title="More options" sub="Optional: other roles, companies to watch, words to skip.">
        <div className="grid gap-x-6 gap-y-5 px-5 pb-5 lg:grid-cols-2">
          <Field label="Other roles you'd accept">
            <TagInput label="Other roles you'd accept" value={p.roles.also_fine} onChange={(also_fine) => nested('roles', { also_fine })} placeholder="Solutions Engineer" />
          </Field>
          <Field label="Roles only if open to freshers">
            <TagInput label="Roles only if open to freshers" value={p.roles.only_if_fresher_friendly} onChange={(only_if_fresher_friendly) => nested('roles', { only_if_fresher_friendly })} placeholder="Product Manager" />
          </Field>
          <Field label="Fields you like" hint={domains.length ? `Read as: ${domains.map((d) => RULES.domains[d].label).join(', ')}` : 'For example: developer tools, fintech, AI. They rank higher.'}>
            <TagInput label="Fields you like" value={p.company_preferences.best_fit_domains} onChange={(best_fit_domains) => nested('company_preferences', { best_fit_domains })} />
          </Field>
          <Field label="Words in a job title to skip">
            <TagInput label="Words in a job title to skip" value={p.dealbreakers.role_keywords} onChange={(role_keywords) => nested('dealbreakers', { role_keywords })} placeholder="customer support" />
          </Field>
          {reloc !== false && (
            <Field label="Move only if the pay is at least" hint={<PayHint text={p.locations.relocate_if_pay_at_least} />}>
              <input aria-label="Move only if the pay is at least" value={p.locations.relocate_if_pay_at_least} onChange={(e) => nested('locations', { relocate_if_pay_at_least: e.target.value })} placeholder="10 LPA" className={field} />
            </Field>
          )}
          <Field label="Pay you'd be very happy with" hint={<PayHint text={p.pay_great} />}>
            <input aria-label="Pay you'd be very happy with" value={p.pay_great} onChange={(e) => save({ pay_great: e.target.value })} placeholder="10 LPA" className={field} />
          </Field>
          <Field label="Name">
            <input aria-label="Name" value={p.name} onChange={(e) => save({ name: e.target.value })} className={field} />
          </Field>
          <Field label="Degree">
            <input aria-label="Degree" value={p.degree} onChange={(e) => save({ degree: e.target.value })} className={field} />
          </Field>
          <div className="lg:col-span-2">
            <Field label="Companies you're watching" hint="Their jobs rank higher.">
              <Watchlist value={p.watchlist} onChange={(watchlist) => save({ watchlist })} />
            </Field>
          </div>
        </div>
      </Fold>

      <Fold title="Resume tailoring and AI key" sub="Files the Tailor button uses, and an optional free AI key.">
        <TailorSetup />
      </Fold>
      <Fold title="Alerts" sub="Telegram or browser messages about strong new matches.">
        <AlertsSetup />
      </Fold>
      <Fold title="Gmail tracking" sub="Move tracker cards from your hiring emails.">
        <GmailSetup onLinked={() => window.dispatchEvent(new Event('jobscoop:gmail'))} />
      </Fold>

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
