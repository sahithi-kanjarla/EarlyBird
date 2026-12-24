import { AiSetup } from '../components/AiSetup'
import { AlertsSetup } from '../components/AlertsSetup'
import { GmailSetup } from '../components/GmailSetup'
import { ChevronDown, Circle, CircleCheck, ClipboardPaste, Download, FileUp, RotateCcw, Trash2, Upload } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { DriveSync } from '../components/DriveSync'
import { PageHeader } from '../components/Page'
import { ResumeSetup } from '../components/ResumeSetup'
import { TagInput } from '../components/TagInput'
import { TailorSetup } from '../components/TailorSetup'
import { Card, Segmented } from '../components/ui'
import { REPO } from '../lib/addCompany'
import { loadBank, loadTemplate } from '../lib/byok'
import { cx } from '../lib/cx'
import { importFiles } from '../lib/importFiles'
import type { Learned } from '../lib/learn'
import { wantedDomains, wantsServiceOut } from '../lib/match'
import { EMPTY_PROFILE, lakh, parsePay, profileToYaml, type Profile as P, type ProfileStore, type WatchItem } from '../lib/profile'
import { RULES } from '../lib/rules'
import type { Sync } from '../lib/useSync'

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

/** The quick questions still without an answer. Kind of work may stay empty. */
function missing(p: P): string[] {
  return [
    [p.roles.primary.length + p.roles.also_fine.length, 'jobs'],
    [p.locations.preferred.length, 'places'],
    [p.grad_year ? 1 : 0, 'year'],
    [p.skills.length, 'skills'],
  ].flatMap(([n, name]) => (n ? [] : [String(name)]))
}

/** The switch stands for two fields of profile.yaml, so both follow it. */
function productOnly(p: P, on: boolean): Partial<P> {
  const others = p.dealbreakers.company_type.filter((t) => !RULES.serviceTypes.has(t))
  return {
    company_preferences: { ...p.company_preferences, product_only: on },
    dealbreakers: { ...p.dealbreakers, company_type: on ? [...others, 'service'] : others },
  }
}

/** One numbered question. */
function Question({ n, title, hint, children }: { n: number; title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex gap-3.5 px-5 py-5 sm:gap-4 sm:px-6" aria-label={title}>
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-subtle text-[13px] font-semibold text-ink" aria-hidden>
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-2.5">
        <h2 className="pt-0.5 text-[15px] font-semibold text-ink">{title}</h2>
        {children}
        {hint && <p className="text-[13px] text-muted">{hint}</p>}
      </div>
    </section>
  )
}

/** Common answers, one tap each. Anything else can be typed. */
const ROLE_IDEAS = ['Software Engineer', 'AI Engineer', 'Data Analyst', 'Full Stack Developer', "Founder's Office", 'Product Manager', 'Business Analyst']
const PLACE_IDEAS = ['Remote', 'Bengaluru', 'Hyderabad', 'Pune', 'Mumbai', 'Gurugram', 'Chennai']
const SKILL_IDEAS = ['Python', 'Java', 'JavaScript', 'React', 'SQL', 'Excel']

/** A section that stays closed until you want it. */
function Fold({ title, sub, open, children }: { title: string; sub: string; open?: boolean; children: ReactNode }) {
  return (
    <Card>
      <details open={open} className="group/fold">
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

/** profile.yaml, projects.yaml and the resume template, read in this browser. */
function ImportFiles({ onImport, profile }: { onImport: (p: P, notes: string[]) => void; profile: P | null }) {
  const [paste, setPaste] = useState(false)
  const [text, setText] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const file = useRef<HTMLInputElement>(null)

  const [have, setHave] = useState(() => ({ bank: !!loadBank(), template: !!loadTemplate() }))
  useEffect(() => {
    const reload = () => setHave({ bank: !!loadBank(), template: !!loadTemplate() })
    window.addEventListener('jobscoop:tailor-files', reload)
    return () => window.removeEventListener('jobscoop:tailor-files', reload)
  }, [])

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
    <div>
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
        For people who keep their facts in files. You do not need them: the resume form above does the same.{' '}
        <a href={`https://github.com/${REPO}/tree/main/profile.example`} target="_blank" rel="noreferrer" className="font-semibold text-ink underline underline-offset-2">
          Example files
        </a>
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
    </div>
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

export function Profile({ store, learned, sync }: { store: ProfileStore; learned: Learned; sync: Sync }) {
  const p = store.profile ?? EMPTY_PROFILE
  const [notes, setNotes] = useState<string[]>([])
  const save = (patch: Partial<P>) => store.save({ ...p, ...patch })
  const nested = <K extends 'locations' | 'roles' | 'dealbreakers' | 'company_preferences'>(k: K, patch: Partial<P[K]>) => save({ [k]: { ...p[k], ...patch } } as Partial<P>)
  const reloc = p.locations.open_to_relocate
  const domains = wantedDomains(p)
  const learnedCount = Object.keys(learned.weights).length
  const left = missing(p)
  const showAi = window.location.hash.endsWith('?ai')
  useEffect(() => {
    if (showAi) document.getElementById('ai-help')?.scrollIntoView()
  }, [showAi])

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Profile" sub={sync.state === 'off' ? 'Your resume and five quick questions. Saved in this browser only.' : 'Your resume and five quick questions. Saved in this browser and your Google Drive.'} />

      <ResumeSetup store={store} />

      <Card className="divide-y divide-line">
        <Question n={1} title="What jobs do you want?" hint="Tap one, or type your own and press Enter.">
          <TagInput label="Jobs you want" value={p.roles.primary} onChange={(primary) => nested('roles', { primary })} placeholder="Type a job title" suggestions={ROLE_IDEAS} />
        </Question>
        <Question n={2} title="Where do you want to work?" hint="Cities, or Remote.">
          <TagInput label="Places" value={p.locations.preferred} onChange={(preferred) => nested('locations', { preferred })} placeholder="Type a city" suggestions={PLACE_IDEAS} />
        </Question>
        <Question n={3} title="When do you finish college?" hint="If you finished, the year you did. New graduates don't see senior jobs.">
          <input inputMode="numeric" maxLength={4} aria-label="Graduation year" value={p.grad_year ?? ''} onChange={(e) => save({ grad_year: e.target.value ? Number(e.target.value) || null : null })} placeholder="2026" className={cx(field, 'max-w-32')} />
        </Question>
        <Question n={4} title="What kind of work?" hint="Pick as many as you like. None means all.">
          <div className="flex flex-wrap gap-2">
            {TYPES.map((t) => (
              <Check key={t.id} checked={p.types_wanted.includes(t.id)} onChange={(on) => save({ types_wanted: on ? [...p.types_wanted, t.id] : p.types_wanted.filter((x) => x !== t.id) })}>
                {t.label}
              </Check>
            ))}
          </div>
        </Question>
        <Question n={5} title="What are you good at?" hint="Skills you could talk about in an interview.">
          <TagInput label="Skills" value={p.skills} onChange={(skills) => save({ skills })} placeholder="Type a skill" suggestions={SKILL_IDEAS} />
        </Question>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
          <p role="status" className="text-[13px] text-muted">
            {left.length ? `Saved as you type. Still to add: ${left.join(', ')}.` : 'All done. Saved.'}
          </p>
          <a href="#/jobs" className="inline-flex h-10 items-center rounded-lg bg-ink px-4 text-sm font-semibold text-white hover:bg-[#27272a]">
            See my jobs
          </a>
        </div>
      </Card>

      <DriveSync sync={sync} />

      <h2 className="pt-2 text-[13px] font-semibold text-muted">Optional</h2>
      <Fold title="Pay, moving and remote" sub="Lowest pay, moving to another city, kinds of remote work.">
        <div className="grid gap-x-6 gap-y-5 px-5 pb-5 sm:grid-cols-2">
          <Field label="Lowest pay you'd take" hint={<PayHint text={p.pay_floor} />}>
            <input aria-label="Lowest pay you'd take" value={p.pay_floor} onChange={(e) => save({ pay_floor: e.target.value })} placeholder="7 LPA" className={field} />
          </Field>
          <Field label="Pay you'd be very happy with" hint={<PayHint text={p.pay_great} />}>
            <input aria-label="Pay you'd be very happy with" value={p.pay_great} onChange={(e) => save({ pay_great: e.target.value })} placeholder="10 LPA" className={field} />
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
          {reloc !== false && (
            <Field label="Move only if the pay is at least" hint={<PayHint text={p.locations.relocate_if_pay_at_least} />}>
              <input aria-label="Move only if the pay is at least" value={p.locations.relocate_if_pay_at_least} onChange={(e) => nested('locations', { relocate_if_pay_at_least: e.target.value })} placeholder="10 LPA" className={field} />
            </Field>
          )}
          <Field label="Remote jobs to show">
            <div className="flex flex-wrap gap-2">
              {SCOPES.map((s) => (
                <Check key={s.id} checked={!p.remote.reject.includes(s.id)} onChange={(on) => save({ remote: setScope(p, s.id, on) })}>
                  {s.label}
                </Check>
              ))}
            </div>
          </Field>
        </div>
      </Fold>
      <Fold title="More about jobs and companies" sub="Backup roles, companies to watch, things to skip.">
        <div className="grid gap-x-6 gap-y-5 px-5 pb-5 sm:grid-cols-2">
          <Field label="Other roles you'd accept">
            <TagInput label="Other roles you'd accept" value={p.roles.also_fine} onChange={(also_fine) => nested('roles', { also_fine })} placeholder="Solutions Engineer" />
          </Field>
          <Field label="Roles only if open to freshers">
            <TagInput label="Roles only if open to freshers" value={p.roles.only_if_fresher_friendly} onChange={(only_if_fresher_friendly) => nested('roles', { only_if_fresher_friendly })} placeholder="Product Manager" />
          </Field>
          <Field label="Fields you like" hint={domains.length ? `Read as: ${domains.map((d) => RULES.domains[d].label).join(', ')}` : 'For example: fintech, AI. They rank higher.'}>
            <TagInput label="Fields you like" value={p.company_preferences.best_fit_domains} onChange={(best_fit_domains) => nested('company_preferences', { best_fit_domains })} />
          </Field>
          <Field label="Words in a job title to skip">
            <TagInput label="Words in a job title to skip" value={p.dealbreakers.role_keywords} onChange={(role_keywords) => nested('dealbreakers', { role_keywords })} placeholder="customer support" />
          </Field>
          <Field label="Companies" hint="Keeps IT service companies out of your Overview and alerts. The Jobs page always has them, in their own section.">
            <Check checked={wantsServiceOut(p)} onChange={(on) => save(productOnly(p, on))}>
              Product companies only
            </Check>
          </Field>
          <Field label="Name">
            <input aria-label="Name" value={p.name} onChange={(e) => save({ name: e.target.value })} className={field} />
          </Field>
          <Field label="Degree">
            <input aria-label="Degree" value={p.degree} onChange={(e) => save({ degree: e.target.value })} className={field} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Companies you're watching" hint="Their jobs rank higher.">
              <Watchlist value={p.watchlist} onChange={(watchlist) => save({ watchlist })} />
            </Field>
          </div>
        </div>
      </Fold>
      <Fold title="Alerts and Gmail" sub="Messages about new matches, and tracking from your hiring emails.">
        <div className="[&>section]:border-0 [&>section]:shadow-none">
          <AlertsSetup />
          <GmailSetup onLinked={() => window.dispatchEvent(new Event('jobscoop:gmail'))} />
        </div>
      </Fold>
      <div id="ai-help" className="scroll-mt-20">
        <Fold title="AI help" sub="Rewords your resume for a job. Everything works without it." open={showAi}>
          <AiSetup />
        </Fold>
      </div>
      <Fold title="Import or export files" sub="profile.yaml, projects.yaml and a LaTeX layout.">
        <ImportFiles
          profile={store.profile}
          onImport={(np, n) => {
            store.save(np)
            setNotes(n)
          }}
        />
        {notes.length > 0 && <p className="px-5 pb-4 text-[13px] text-muted">{notes.join(' · ')}</p>}
        <TailorSetup />
      </Fold>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-1 text-[13px] text-muted">
        <a href="#/help" className="font-semibold hover:text-ink">
          How it works
        </a>
        <a href="#/privacy" className="font-semibold hover:text-ink">
          Privacy and deleting my data
        </a>
        {learnedCount > 0 && (
          <button type="button" onClick={learned.reset} title={`${learnedCount} signals from jobs you saved and hid`} className="inline-flex items-center gap-1.5 font-semibold hover:text-ink">
            <RotateCcw className="size-3.5" aria-hidden /> Forget what it learned from my saves
          </button>
        )}
        {store.profile && (
          <button type="button" onClick={() => confirm(sync.state === 'off' ? 'Clear your five answers and other preferences?' : 'Clear your five answers and other preferences, here and on your other devices?') && store.clear()} className="inline-flex items-center gap-1.5 font-semibold hover:text-ink">
            <Trash2 className="size-3.5" aria-hidden /> Clear my answers
          </button>
        )}
      </div>
    </div>
  )
}
