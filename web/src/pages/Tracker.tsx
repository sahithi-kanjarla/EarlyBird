import { ArrowUpRight, Download, ListChecks, Upload } from 'lucide-react'
import { useState } from 'react'
import { EmptyState, PageHeader } from '../components/Page'
import { CompanyLogo } from '../components/CompanyLogo'
import { Card } from '../components/ui'
import { cx } from '../lib/cx'
import { MAIL_LABEL } from '../lib/inbox'
import { download } from '../lib/tailor'
import {
  byStage,
  daysSince,
  exportTracker,
  importTracker,
  move,
  NEXT_STEPS,
  progress,
  setNote,
  STAGE_LABEL,
  STAGES,
  toggleStep,
  type Stage,
  type Tracked,
  type TrackerStore,
} from '../lib/tracker'

const TONE: Record<Stage, string> = {
  saved: 'bg-subtle',
  applied: 'bg-subtle',
  screening: 'bg-fresh-soft',
  interview: 'bg-fresh-soft',
  offer: 'bg-leaf-soft',
  rejected: 'bg-subtle opacity-70',
}

function Item({ it, now, tracker }: { it: Tracked; now: Date; tracker: TrackerStore }) {
  const applied = daysSince(it.applied_at, now)
  const [note, setText] = useState(it.note ?? '')
  const steps = NEXT_STEPS[it.stage]
  return (
    <li className="rounded-lg border border-line bg-surface p-3">
      <div className="flex items-start gap-2.5">
        <CompanyLogo name={it.company} size="sm" />
        <div className="min-w-0">
          <a href={it.apply_url} target="_blank" rel="noreferrer" className="group inline-flex items-start gap-1 text-sm font-semibold text-ink hover:underline">
            <span className="break-words">{it.title}</span>
            <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-muted group-hover:text-ink" aria-hidden />
          </a>
          <p className="text-xs text-muted">
            {it.company}
            {it.location ? ` · ${it.location}` : ''}
          </p>
        </div>
      </div>
      {applied !== null && <p className="mt-1 text-xs text-muted">Applied {applied === 0 ? 'today' : `${applied} day${applied === 1 ? '' : 's'} ago`}</p>}
      {!!it.history?.length && (
        <ul className="mt-1.5 space-y-0.5 border-l-2 border-line pl-2 text-xs text-muted">
          {it.history.slice(-3).map((h) => (
            <li key={h.at + h.stage}>
              <a href={h.link} target="_blank" rel="noreferrer" className="hover:text-ink hover:underline">
                {MAIL_LABEL[h.stage as keyof typeof MAIL_LABEL] ?? h.stage} · {new Date(h.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
              </a>
            </li>
          ))}
        </ul>
      )}
      <details className="group/steps mt-2 text-xs">
        <summary className="cursor-pointer font-medium text-ink-2 select-none">
          Next steps <span className="font-normal text-muted">{steps.filter((_, i) => it.done?.includes(`${it.stage}:${i}`)).length} of {steps.length}</span>
        </summary>
        <ul className="mt-1.5 space-y-1.5">
          {steps.map((s, i) => {
            const done = !!it.done?.includes(`${it.stage}:${i}`)
            return (
              <li key={s}>
                <label className="flex cursor-pointer items-start gap-2 text-ink-2">
                  <input type="checkbox" checked={done} onChange={() => tracker.update((t) => toggleStep(t, it.id, i))} className="mt-px size-3.5 shrink-0 accent-[#0a0a0a]" />
                  <span className={done ? 'text-faint line-through' : ''}>{s}</span>
                </label>
              </li>
            )
          })}
        </ul>
      </details>
      <div className="mt-2 flex items-center gap-2">
        <label className="sr-only" htmlFor={`stage-${it.id}`}>
          Stage for {it.title}
        </label>
        <select
          id={`stage-${it.id}`}
          value={it.stage}
          onChange={(e) => tracker.update((t) => move(t, it.id, e.target.value as Stage, new Date()))}
          className="h-8 flex-1 rounded-md border border-line bg-surface px-2 text-[13px]"
        >
          {STAGES.map((s) => (
            <option key={s} value={s}>
              {STAGE_LABEL[s]}
            </option>
          ))}
        </select>
      </div>
      <input
        value={note}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => note !== (it.note ?? '') && tracker.update((t) => setNote(t, it.id, note))}
        placeholder="Note (recruiter, next step…)"
        aria-label={`Note for ${it.title}`}
        className="mt-2 h-8 w-full rounded-md border border-line bg-surface px-2 text-[13px]"
      />
    </li>
  )
}

export function Tracker({ tracker, now }: { tracker: TrackerStore; now: Date }) {
  const groups = byStage(tracker.data)
  const total = Object.keys(tracker.data.items).length
  const { sent, week, answered } = progress(tracker.data, now)
  const [msg, setMsg] = useState('')
  return (
    <div className="space-y-5">
      <PageHeader
        title="Tracker"
        sub="Saved, applied, screening, interview and offer in one place. Kept in this browser; export it to move to another device."
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => download('jobscoop-tracker.json', exportTracker(tracker.data), 'application/json')}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium text-ink hover:bg-subtle"
            >
              <Download className="size-4" aria-hidden /> Export
            </button>
            <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium text-ink hover:bg-subtle">
              <Upload className="size-4" aria-hidden /> Import
              <input
                type="file"
                accept=".json"
                aria-label="Import tracker"
                className="sr-only"
                onChange={(e) =>
                  e.target.files?.[0]?.text().then((text) => {
                    try {
                      const data = importTracker(text)
                      tracker.update(() => data)
                      setMsg(`Imported ${Object.keys(data.items).length} items.`)
                    } catch (err) {
                      setMsg((err as Error).message)
                    }
                  })
                }
              />
            </label>
          </div>
        }
      />
      <div className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
        <label htmlFor="follow-days">Remind me to follow up after</label>
        <input
          id="follow-days"
          type="number"
          min={1}
          max={60}
          value={tracker.data.followUpDays}
          onChange={(e) =>
            tracker.update((t) => ({
              ...t,
              followUpDays: Math.max(1, Number(e.target.value) || 7),
            }))
          }
          className="h-8 w-16 rounded-md border border-line bg-surface px-2"
        />
        <span>days without news.</span>
        {msg && (
          <span role="status" className="text-muted">
            {msg}
          </span>
        )}
      </div>
      {sent > 0 && (
        <p className="text-sm text-muted">
          <span className="font-semibold text-ink">{week}</span> applied in the last 7 days · <span className="font-semibold text-ink">{sent}</span> in all ·{' '}
          <span className="font-semibold text-ink">{answered}</span> answered{sent >= 10 && ` (${Math.round((100 * answered) / sent)}%)`}
        </p>
      )}
      {total ? (
        <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
          {STAGES.map((s) => (
            <Card key={s} className={cx('min-w-0 p-3', TONE[s])}>
              <h2 className="mb-2 flex items-center justify-between text-sm font-semibold text-ink">
                {STAGE_LABEL[s]} <span className="text-xs font-medium text-muted tabular-nums">{groups[s].length}</span>
              </h2>
              <ul className="space-y-2">
                {groups[s].map((it) => (
                  <Item key={it.id} it={it} now={now} tracker={tracker} />
                ))}
                {!groups[s].length && <li className="text-xs text-muted">Nothing here.</li>}
              </ul>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState icon={<ListChecks className="size-6" />} title="Nothing tracked yet">
            Save a job, or click Apply on one: JobScoop asks if you applied when you come back.
            <a href="#/jobs" className="mt-5 inline-flex h-9 items-center rounded-lg bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-[#27272a]">
              Browse jobs
            </a>
          </EmptyState>
        </Card>
      )}
    </div>
  )
}
