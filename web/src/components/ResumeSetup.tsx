import { CircleCheck, FileUp, Loader2, PencilLine, Plus, Trash2, TriangleAlert } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { loadBank, saveBank, type Bank } from '../lib/byok'
import { cx } from '../lib/cx'
import { EMPTY_PROFILE, type ProfileStore } from '../lib/profile'
import { bankFrom, draftFrom, draftFromSaved, emptyDraft, emptyEntry, onTopOf, problems, profileFrom, tips, type Draft, type DraftEntry } from '../lib/resumeDraft'
import { loadContact, saveContact } from '../lib/resumeHeader'
import { combine, stable, type Json } from '../lib/syncDoc'
import { TagInput } from './TagInput'
import { Card } from './ui'

const field = 'min-h-10 w-full rounded-lg border border-line bg-surface px-3 py-2 text-base placeholder:text-faint focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none sm:text-sm'
const main = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-ink px-4 text-sm font-semibold text-white hover:bg-[#27272a] disabled:opacity-50'
const quiet = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line px-4 text-sm font-semibold text-ink hover:bg-subtle'

function Text({ label, value, onChange, placeholder, rows, type }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; type?: string }) {
  const id = useId()
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="text-[13px] font-medium text-ink-2">
        {label}
      </label>
      {rows ? (
        <textarea id={id} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={field} />
      ) : (
        <input id={id} type={type ?? 'text'} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={field} />
      )}
    </div>
  )
}

const PARTS = ['you', 'education', 'work', 'projects', 'skills', 'more'] as const
type Part = (typeof PARTS)[number]

/** One part of the form. It has to be ticked before anything is saved; a change unticks it. */
function PartCard({ title, hint, done, onDone, children }: { title: string; hint: string; done: boolean; onDone: (v: boolean) => void; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 border-t border-line px-4 py-5 sm:px-6">
      <div>
        <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
        <p className="text-[13px] text-muted">{hint}</p>
      </div>
      {children}
      <label className={cx('flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 text-sm font-semibold', done ? 'border-ink bg-subtle text-ink' : 'border-line-strong text-ink-2')}>
        <input type="checkbox" checked={done} onChange={(e) => onDone(e.target.checked)} className="size-5 accent-[#0a0a0a]" />I read this and it is right
      </label>
    </section>
  )
}

function Unsure() {
  return (
    <p className="flex items-start gap-1.5 text-[13px] font-semibold text-ink">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> We were not sure about this one. Please check which box each part belongs in.
    </p>
  )
}

function Entries({ value, onChange, job }: { value: DraftEntry[]; onChange: (v: DraftEntry[]) => void; job: boolean }) {
  const what = job ? 'job' : 'project'
  const set = (i: number, patch: Partial<DraftEntry>) => onChange(value.map((e, j) => (j === i ? { ...e, ...patch } : e)))
  return (
    <div className="space-y-3">
      {value.map((e, i) => (
        <fieldset key={i} className="space-y-3 rounded-lg border border-line p-3">
          <legend className="sr-only">
            {what} {i + 1}
          </legend>
          {e.unsure && <Unsure />}
          <div className="grid gap-3 sm:grid-cols-2">
            <Text label={job ? 'Your role' : 'Project name'} value={e.title} onChange={(title) => set(i, { title })} placeholder={job ? 'Software Intern' : 'Bus tracker'} />
            {job ? <Text label="Company" value={e.org} onChange={(org) => set(i, { org })} /> : <Text label="Link to the code or a live demo (optional)" type="url" value={e.link} onChange={(link) => set(i, { link })} placeholder="https://github.com/…" />}
            <Text label="When" value={e.dates} onChange={(dates) => set(i, { dates })} placeholder="May 2025 - Jul 2025" />
            {job && <Text label="Place (optional)" value={e.location} onChange={(location) => set(i, { location })} />}
          </div>
          <Text label="What you did (one point on each line)" rows={Math.min(8, Math.max(3, e.bullets.length + 1))} value={e.bullets.join('\n')} onChange={(t) => set(i, { bullets: t.split('\n') })} placeholder={'Built the login page in React\nCut loading time from 9 to 2 seconds'} />
          <div className="space-y-1">
            <p className="text-[13px] font-medium text-ink-2">Tools you used</p>
            <TagInput label={`Tools used, ${what} ${i + 1}`} value={e.tech} onChange={(tech) => set(i, { tech })} placeholder="Python, React…" />
          </div>
          <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink">
            <Trash2 className="size-4" aria-hidden /> Remove this {what}
          </button>
        </fieldset>
      ))}
      <button type="button" onClick={() => onChange([...value, emptyEntry()])} className={quiet}>
        <Plus className="size-4" aria-hidden /> Add a {what}
      </button>
    </div>
  )
}

function Editor({ draft, setDraft, fromPdf, replaces, onSave, onCancel }: { draft: Draft; setDraft: (d: Draft) => void; fromPdf: boolean; replaces: boolean; onSave: () => void; onCancel: () => void }) {
  const [ok, setOk] = useState<Part[]>([])
  const top = useRef<HTMLHeadingElement>(null)
  useEffect(() => top.current?.focus(), [])
  const card = (part: Part) => ({ done: ok.includes(part), onDone: (v: boolean) => setOk(v ? [...ok, part] : ok.filter((x) => x !== part)) })
  const set = (part: Part, patch: Partial<Draft>) => {
    setDraft({ ...draft, ...patch })
    setOk(ok.filter((x) => x !== part))
  }
  const d = draft
  const wrong = problems(d)
  const better = tips(d)
  const left = PARTS.length - ok.length
  const school = (i: number, patch: object) => set('education', { education: d.education.map((e, j) => (j === i ? { ...e, ...patch } : e)) })
  const group = (i: number, patch: object) => set('skills', { skills: d.skills.map((g, j) => (j === i ? { ...g, ...patch } : g)) })

  return (
    <div>
      <div className="space-y-2 px-4 pt-5 pb-4 sm:px-6">
        <h2 ref={top} tabIndex={-1} className="text-lg font-semibold text-ink outline-none!">
          {fromPdf ? 'Check what we read' : 'Your resume facts'}
        </h2>
        <p className="text-sm text-ink-2">
          {fromPdf ? 'These words are copied from your PDF. A program read it, so it can be wrong. Correct each part, then tick it.' : 'Write only what is true. Leave a box empty if you have nothing for it, then tick each part.'} Nothing is saved until you press Save.
        </p>
        {fromPdf && replaces && <p className="rounded-lg border border-ink p-3 text-[13px] font-semibold text-ink">Saving replaces what you had: jobs, projects or skills that are not in this PDF go away. Parts the PDF does not have are kept and shown below.</p>}
        {d.left.length > 0 && (
          <details open className="rounded-lg border border-line-strong p-3 text-sm">
            <summary className="cursor-pointer font-semibold text-ink">{d.left.length} lines we did not know where to put</summary>
            <p className="mt-1 text-[13px] text-muted">They are not saved. Copy anything useful into a box below.</p>
            <ul className="mt-2 space-y-1 text-ink-2 select-text">
              {d.left.map((l, i) => (
                <li key={i} className="break-words">
                  {l}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      <PartCard title="You" hint="The top of your resume." {...card('you')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Text label="Full name" value={d.name} onChange={(name) => set('you', { name })} />
          <Text label="Email" type="email" value={d.email} onChange={(email) => set('you', { email })} />
          <Text label="Phone (optional)" type="tel" value={d.phone} onChange={(phone) => set('you', { phone })} />
          <Text label="City" value={d.city} onChange={(city) => set('you', { city })} />
          <Text label="Year you finish college" value={d.year} onChange={(year) => set('you', { year })} placeholder="2026" />
        </div>
        <Text label="Links (one on each line)" rows={2} value={d.links.join('\n')} onChange={(t) => set('you', { links: t.split('\n') })} placeholder="https://github.com/you" />
      </PartCard>

      <PartCard title="Education" hint="Newest first." {...card('education')}>
        {d.education.map((e, i) => (
          <fieldset key={i} className="space-y-3 rounded-lg border border-line p-3">
            <legend className="sr-only">School {i + 1}</legend>
            {e.unsure && <Unsure />}
            <div className="grid gap-3 sm:grid-cols-2">
              <Text label="Degree or class" value={e.degree} onChange={(degree) => school(i, { degree })} placeholder="B.Tech in Computer Science" />
              <Text label="College or school" value={e.school} onChange={(s) => school(i, { school: s })} />
              <Text label="When" value={e.dates} onChange={(dates) => school(i, { dates })} placeholder="Aug 2022 - Jun 2026" />
              <Text label="Marks (optional)" value={e.detail} onChange={(detail) => school(i, { detail })} placeholder="CGPA: 8.4/10" />
            </div>
            <button type="button" onClick={() => set('education', { education: d.education.filter((_, j) => j !== i) })} className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink">
              <Trash2 className="size-4" aria-hidden /> Remove
            </button>
          </fieldset>
        ))}
        <button type="button" onClick={() => set('education', { education: [...d.education, { degree: '', school: '', dates: '', detail: '' }] })} className={quiet}>
          <Plus className="size-4" aria-hidden /> Add a school
        </button>
      </PartCard>

      <PartCard title="Jobs and internships" hint="None yet? That is fine. Projects count too." {...card('work')}>
        <Entries job value={d.experience} onChange={(experience) => set('work', { experience })} />
      </PartCard>

      <PartCard title="Projects" hint="College projects, your own apps, open source. The best two or three are picked for each job." {...card('projects')}>
        <Entries job={false} value={d.projects} onChange={(projects) => set('projects', { projects })} />
      </PartCard>

      <PartCard title="Skills" hint="Only what you could talk about in an interview." {...card('skills')}>
        {d.skills.map((g, i) => (
          <div key={i} className="space-y-2 rounded-lg border border-line p-3">
            <Text label="Group name" value={g.group} onChange={(v) => group(i, { group: v })} placeholder="Languages" />
            <TagInput label={`Skills in group ${i + 1}`} value={g.items} onChange={(items) => group(i, { items })} placeholder="Type a skill" />
          </div>
        ))}
        <button type="button" onClick={() => set('skills', { skills: [...d.skills, { group: d.skills.length ? '' : 'Skills', items: [] }] })} className={quiet}>
          <Plus className="size-4" aria-hidden /> Add {d.skills.length ? 'another group' : 'skills'}
        </button>
      </PartCard>

      <PartCard title="About you and achievements" hint="Both optional." {...card('more')}>
        <Text label="One or two lines about you" rows={3} value={d.summaries.join('\n\n')} onChange={(t) => set('more', { summaries: t.split(/\n\s*\n/) })} placeholder="Computer science graduate who builds small, useful web tools." />
        <Text label="Achievements (one on each line)" rows={3} value={d.achievements.join('\n')} onChange={(t) => set('more', { achievements: t.split('\n') })} />
      </PartCard>

      <div className="space-y-3 border-t border-line px-4 py-5 sm:px-6">
        {better.length > 0 && (
          <div className="mb-3 text-[13px] text-ink-2">
            <p className="font-semibold text-ink">To make it stronger</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {better.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        )}
        {wrong.length > 0 && (
          <ul className="space-y-1 text-[13px] font-semibold text-ink">
            {wrong.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        <p role="status" className="text-[13px] text-muted">
          {left ? `${left} of ${PARTS.length} parts still to tick.` : 'All parts checked.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={left > 0 || wrong.length > 0} onClick={onSave} className={cx(main, 'flex-1 sm:flex-none')}>
            Save my resume
          </button>
          <button type="button" onClick={onCancel} className={quiet}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

const DRAFT = 'jobscoop:resume-draft'
interface Open {
  draft: Draft
  fromPdf: boolean
  /** What was saved when the form was opened. */
  base: Bank | null
}
function readOpen(): Open | null {
  try {
    const o = JSON.parse(sessionStorage.getItem(DRAFT) ?? 'null') as Open | null
    return o?.draft && Array.isArray(o.draft.projects) ? o : null
  } catch {
    return null
  }
}

/** Start from a resume PDF or an empty form, check every fact, save. All in this browser, no AI. */
export function ResumeSetup({ store }: { store: ProfileStore }) {
  const [bank, setBank] = useState(loadBank)
  // An unfinished form survives a reload of this tab, not longer.
  const [open, setOpen] = useState<Open | null>(readOpen)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (open) sessionStorage.setItem(DRAFT, JSON.stringify(open))
    else sessionStorage.removeItem(DRAFT)
  }, [open])
  useEffect(() => {
    const reload = () => setBank(loadBank())
    window.addEventListener('jobscoop:tailor-files', reload)
    return () => window.removeEventListener('jobscoop:tailor-files', reload)
  }, [])

  const choose = async (f: File) => {
    setBusy(true)
    setMsg('')
    try {
      const { readResume } = await import('../lib/resumeText')
      const read = draftFrom(await readResume(f))
      setOpen({ draft: onTopOf(read, draftFromSaved(bank, store.profile, loadContact())), fromPdf: true, base: bank })
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const byHand = () => {
    const d = draftFromSaved(bank, store.profile, loadContact())
    setMsg('')
    setOpen({ draft: bank ? d : { ...emptyDraft(), ...d, projects: [emptyEntry()], education: [{ degree: store.profile?.degree ?? '', school: '', dates: '', detail: '' }], skills: [{ group: 'Skills', items: store.profile?.skills ?? [] }] }, fromPdf: false, base: bank })
  }
  const save = () => {
    const base = open!.base ?? null
    let next = bankFrom(open!.draft, base)
    // Another tab or device added something while the form was open: keep that too.
    const now = loadBank()
    if (now && stable(now) !== stable(base)) next = combine((base ?? undefined) as Json | undefined, now as unknown as Json, next as unknown as Json, '', []) as unknown as Bank
    saveBank(next)
    saveContact({ email: open!.draft.email.trim(), phone: open!.draft.phone.trim() })
    store.save(profileFrom(open!.draft, store.profile ?? EMPTY_PROFILE))
    setBank(next)
    setOpen(null)
    setMsg('Saved. Open any job and press Tailor resume.')
    window.dispatchEvent(new Event('jobscoop:tailor-files'))
  }

  if (open) {
    return (
      <Card>
        <Editor key={open.fromPdf ? 'pdf' : 'form'} draft={open.draft} setDraft={(draft) => setOpen({ ...open, draft })} fromPdf={open.fromPdf} replaces={!!bank} onSave={save} onCancel={() => confirm('Leave without saving?') && setOpen(null)} />
      </Card>
    )
  }
  const jobs = bank?.experience?.length ?? 0
  const projects = bank?.projects?.length ?? 0
  return (
    <Card className="p-4 sm:p-6">
      <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
        {bank && <CircleCheck className="size-5 shrink-0" aria-hidden />} {bank ? 'Your resume is ready' : 'Start with your resume'}
      </h2>
      <p className="mt-1 text-sm text-ink-2">
        {bank ? `${projects} ${projects === 1 ? 'project' : 'projects'} and ${jobs} ${jobs === 1 ? 'job' : 'jobs'} saved. JobScoop makes a one-page resume from them for each job.` : 'JobScoop then makes a one-page resume for each job, using only your own facts. Your file is read on this device and is not uploaded.'}
      </p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        {bank && (
          <button type="button" onClick={byHand} className={main}>
            <PencilLine className="size-4" aria-hidden /> Check or change it
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => file.current?.click()} className={bank ? quiet : main}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <FileUp className="size-4" aria-hidden />} {busy ? 'Reading…' : bank ? 'Use a newer PDF' : 'Choose my resume PDF'}
        </button>
        {!bank && (
          <button type="button" onClick={byHand} className={quiet}>
            <PencilLine className="size-4" aria-hidden /> Fill in a form instead
          </button>
        )}
        <input
          ref={file}
          type="file"
          accept="application/pdf,.pdf"
          aria-label="Your resume PDF"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void choose(f)
            e.target.value = ''
          }}
        />
      </div>
      {msg && (
        <p role="status" className="mt-3 text-sm font-semibold text-ink">
          {msg}
        </p>
      )}
    </Card>
  )
}
