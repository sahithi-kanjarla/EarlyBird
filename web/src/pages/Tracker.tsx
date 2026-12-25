import { ArrowUpRight, Download, ListChecks, Upload, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { MadeResumes } from '../components/MadeResumes'
import { SentCopy } from '../components/SentCopy'
import { Badge } from '../components/ui'
import { checkOpen, readChecks } from '../lib/postings'
import { keepFiles, tidyFiles, type Tidied } from '../lib/retention'
import { allSaved, dropSaved, mergeSaved, noteApplied, type Saved } from '../lib/vault'
import { EmptyState, PageHeader } from '../components/Page'
import { CompanyLogo } from '../components/CompanyLogo'
import { Card, CardHeader } from '../components/ui'
import { cx } from '../lib/cx'
import { MAIL_LABEL } from '../lib/inbox'
import { usePosts } from '../lib/posts'
import { download } from '../lib/tailor'
import {
  byStage,
  daysSince,
  exportTracker,
  importTracker,
  move,
  NEXT_STEPS,
  progress,
  remove,
  setNote,
  STAGE_LABEL,
  STAGES,
  toggleStep,
  type Stage,
  type Tracked,
  type TrackerStore,
} from '../lib/tracker'
import { PostList } from './Posts'
import type { PageProps } from './types'

type Shown = Stage | 'all'

const control = 'h-9 rounded-lg border border-line bg-surface px-2.5 text-[13px]'

interface ItemProps {
  it: Tracked
  now: Date
  /** Still in the job list, so its details can open here. */
  listed: boolean
  /** The company's own site says the job is gone. */
  closed: boolean
  /** We hold a copy of what was sent. */
  kept: boolean
  goes?: Date
  onOpen: () => void
  onStage: (stage: Stage) => void
  onRemove: () => void
  tracker: TrackerStore
}

function Item({ it, now, listed, closed, kept, goes, onOpen, onStage, onRemove, tracker }: ItemProps) {
  const applied = daysSince(it.applied_at, now)
  const [note, setText] = useState(it.note ?? '')
  const steps = NEXT_STEPS[it.stage]
  const facts = [
    it.company,
    it.location,
    applied !== null && `Applied ${applied === 0 ? 'today' : `${applied} day${applied === 1 ? '' : 's'} ago`}`,
    !listed && !closed && 'No longer in the list',
  ].filter(Boolean)
  return (
    <li className="px-4 py-4 sm:px-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:gap-6">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <CompanyLogo name={it.company} size="sm" />
          <div className="min-w-0 flex-1">
            {listed ? (
              <button type="button" onClick={onOpen} className="text-left text-sm font-semibold break-words text-ink hover:underline">
                {it.title}
              </button>
            ) : (
              <p className="text-sm font-semibold break-words text-ink">{it.title}</p>
            )}
            <p className="mt-0.5 text-[13px] break-words text-muted">
              {closed && (
                <span className="mr-1.5 align-middle">
                  <Badge tone="outline">Job closed</Badge>
                </span>
              )}
              {facts.join(' · ')}
            </p>
            {!!it.history?.length && (
              <ul className="mt-2 space-y-0.5 border-l-2 border-line pl-2 text-xs text-muted">
                {it.history.slice(-3).map((h) => (
                  <li key={h.at + h.stage}>
                    <a href={h.link} target="_blank" rel="noreferrer" className="hover:text-ink hover:underline">
                      {MAIL_LABEL[h.stage as keyof typeof MAIL_LABEL] ?? h.stage} · {new Date(h.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    </a>
                  </li>
                ))}
              </ul>
            )}
            {kept && <SentCopy key={`${it.applied_at}${goes}`} id={it.id} sent={it.stage !== 'saved'} goes={goes} />}
            <details className="mt-2 text-[13px]">
              <summary className="cursor-pointer font-medium text-ink-2 select-none">
                Next steps{' '}
                <span className="font-normal text-muted">
                  {steps.filter((_, i) => it.done?.includes(`${it.stage}:${i}`)).length} of {steps.length}
                </span>
              </summary>
              <ul className="mt-1.5 space-y-1.5">
                {steps.map((s, i) => {
                  const done = !!it.done?.includes(`${it.stage}:${i}`)
                  return (
                    <li key={s}>
                      <label className="flex cursor-pointer items-start gap-2 text-ink-2">
                        <input type="checkbox" checked={done} onChange={() => tracker.update((t) => toggleStep(t, it.id, i))} className="mt-0.5 size-3.5 shrink-0 accent-[#0a0a0a]" />
                        <span className={done ? 'text-faint line-through' : ''}>{s}</span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            </details>
          </div>
        </div>
        <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] gap-2 lg:w-80">
          <select aria-label={`Stage for ${it.title}`} value={it.stage} onChange={(e) => onStage(e.target.value as Stage)} className={cx(control, 'min-w-0')}>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABEL[s]}
              </option>
            ))}
          </select>
          <a href={it.apply_url} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1 rounded-lg border border-line px-3 text-[13px] font-medium text-ink hover:bg-subtle">
            Posting <ArrowUpRight className="size-3.5" aria-hidden />
          </a>
          <button type="button" onClick={onRemove} aria-label={`Remove ${it.title}`} title="Remove" className="grid size-9 place-items-center rounded-lg text-faint hover:bg-subtle hover:text-ink">
            <X className="size-4" aria-hidden />
          </button>
          <input
            value={note}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => note !== (it.note ?? '') && tracker.update((t) => setNote(t, it.id, note))}
            placeholder="Note (recruiter, next step…)"
            aria-label={`Note for ${it.title}`}
            className={cx(control, 'col-span-3 w-full min-w-0')}
          />
        </div>
      </div>
    </li>
  )
}

/** Saved jobs and applications in one list, grouped by stage. */
export function Tracker({ tracker, now, feed, saved, openJob, initial = 'all' }: PageProps & { initial?: Shown }) {
  const [shown, setShown] = useState<Shown>(initial)
  const { posts, remove: removePost } = usePosts()
  const jobs = useMemo(() => new Map(feed.jobs.map((j) => [j.id, j])), [feed])
  const groups = byStage(tracker.data)
  const total = Object.keys(tracker.data.items).length
  const { sent, week, answered } = progress(tracker.data, now)
  const [msg, setMsg] = useState('')
  const [copies, setCopies] = useState<Saved[]>([])
  const [tidy, setTidy] = useState<Tidied>({ soon: [], removed: 0 })
  const kept = useMemo(() => new Set(copies.map((a) => a.id)), [copies])
  const [checks, setChecks] = useState(readChecks)
  const items = tracker.data.items
  useEffect(() => {
    void tidyFiles(tracker.data, new Date())
      .then((t) => (setTidy((old) => ({ soon: t.soon, removed: old.removed + t.removed })), allSaved()))
      .then(setCopies)
      .catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items])
  const reload = () => void allSaved().then(setCopies)
  const made = copies.filter((a) => a.state !== 'sent' && (items[a.id]?.stage ?? 'saved') === 'saved').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  // Jobs that left our list may be closed: ask the company's own hiring system, once a day.
  const unlisted = useMemo(() => Object.keys(items).filter((id) => !jobs.has(id) && items[id].stage !== 'rejected').join('\n'), [items, jobs])
  useEffect(() => {
    if (unlisted) void checkOpen(unlisted.split('\n')).then(setChecks)
  }, [unlisted])
  // The bookmark and the Saved stage are the same thing, so they change together.
  const setStage = (it: Tracked, stage: Stage) => {
    if (stage === 'saved' && !saved.items.has(it.id)) saved.toggle(it.id)
    tracker.update((t) => move(t, it.id, stage, new Date()))
    if (it.stage === 'saved' && stage !== 'saved') void noteApplied(it, new Date()).then(reload).catch(() => undefined)
  }
  const drop = (it: Tracked) => {
    if ((it.stage !== 'saved' || it.note || kept.has(it.id)) && !window.confirm(`Remove "${it.title}" from the tracker? Its note, history and the copy of what you sent go too.`)) return
    if (saved.items.has(it.id)) saved.toggle(it.id)
    tracker.update((t) => remove(t, it.id))
    void dropSaved(it.id).catch(() => undefined)
  }
  const stages = STAGES.filter((s) => (shown === 'all' ? groups[s].length > 0 : s === shown))
  return (
    <div className="space-y-5">
      <PageHeader
        title="Tracker"
        sub="Jobs you saved and jobs you applied to, in one place. Kept in this browser; export it to move to another device."
        actions={
          <div className="flex flex-wrap gap-2">
            <a href="#/group" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium text-ink hover:bg-subtle">
              Apply to a group
            </a>
            <button
              type="button"
              onClick={() =>
                void allSaved()
                  .catch(() => [])
                  .then((sent) => {
                    download('jobscoop-tracker.json', exportTracker(tracker.data, sent), 'application/json')
                    setMsg(sent.length ? `Saved with ${sent.length} ${sent.length === 1 ? 'application' : 'applications'}. The file holds your resumes and answers, so keep it private.` : 'Saved.')
                  })
              }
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
                  e.target.files?.[0]?.text().then(async (text) => {
                    try {
                      const { applications, ...data } = importTracker(text)
                      await mergeSaved(applications)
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
      {(tidy.soon.length > 0 || tidy.removed > 0) && (
        <div role="status" className="rounded-xl border border-line-strong bg-surface p-4 text-sm text-ink-2">
          {tidy.removed > 0 && <p>To save space, {tidy.removed} old resume {tidy.removed === 1 ? 'PDF was' : 'PDFs were'} removed. All the text is still here.</p>}
          {tidy.soon.length > 0 && (
            <p>
              {tidy.soon.length} old resume {tidy.soon.length === 1 ? 'PDF goes' : 'PDFs go'} from {tidy.soon.map((x) => x.on).sort((a, b) => +a - +b)[0].toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })} to save space: rejected 30 days ago, or no reply for 6 months. All the text stays.{' '}
              <button type="button" onClick={() => void keepFiles(tidy.soon.map((x) => x.id), new Date()).then(() => (setTidy({ soon: [], removed: 0 }), reload()))} className="font-semibold text-ink underline">
                Keep {tidy.soon.length === 1 ? 'it' : 'them all'} for good
              </button>
            </p>
          )}
        </div>
      )}
      {sent > 0 && (
        <p className="text-sm text-muted">
          <span className="font-semibold text-ink">{week}</span> applied in the last 7 days · <span className="font-semibold text-ink">{sent}</span> in all ·{' '}
          <span className="font-semibold text-ink">{answered}</span> answered{sent >= 10 && ` (${Math.round((100 * answered) / sent)}%)`}
        </p>
      )}
      {total ? (
        <>
          <div role="group" aria-label="Show stage" className="flex flex-wrap gap-2">
            {(['all', ...STAGES] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={shown === s}
                onClick={() => setShown(s)}
                className={cx(
                  'inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium',
                  shown === s ? 'border-brand bg-brand text-white' : 'border-line bg-surface text-ink-2 hover:bg-subtle',
                )}
              >
                {s === 'all' ? 'All' : STAGE_LABEL[s]}
                <span className="tabular-nums opacity-60">{s === 'all' ? total : groups[s].length}</span>
              </button>
            ))}
          </div>
          {stages.map((s) => (
            <Card key={s} className="overflow-hidden">
              <h2 className="border-b border-line px-4 py-3 text-sm font-semibold text-ink sm:px-5">
                {STAGE_LABEL[s]} <span className="font-medium text-muted tabular-nums">{groups[s].length}</span>
              </h2>
              <ul className="divide-y divide-line">
                {groups[s].map((it) => (
                  <Item
                    key={it.id}
                    it={it}
                    now={now}
                    listed={jobs.has(it.id)}
                    closed={!jobs.has(it.id) && checks[it.id]?.state === 'closed'}
                    kept={kept.has(it.id)}
                    goes={tidy.soon.find((x) => x.id === it.id)?.on}
                    onOpen={() => openJob(jobs.get(it.id)!)}
                    onStage={(stage) => setStage(it, stage)}
                    onRemove={() => drop(it)}
                    tracker={tracker}
                  />
                ))}
                {!groups[s].length && <li className="px-5 py-6 text-sm text-muted">Nothing at this stage.</li>}
              </ul>
            </Card>
          ))}
        </>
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
      <MadeResumes list={made} onDelete={(id) => void dropSaved(id).then(reload)} />
      {posts.length > 0 && (
        <Card className="overflow-hidden">
          <CardHeader title="Saved hiring posts" sub="Posts you pasted on the Hiring posts page." />
          <div className="border-t border-line">
            <PostList posts={posts} onRemove={removePost} />
          </div>
        </Card>
      )}
    </div>
  )
}
