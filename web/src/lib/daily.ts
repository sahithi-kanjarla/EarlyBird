// "To do today": what waits for the user. Follow-ups that are due, jobs they saved and have not
// applied to, and one small startup to write to. New jobs, deadlines and news have widgets of
// their own on the Overview, so nothing is listed twice. The picks stay the same all day. A ticked item stays until midnight; a skipped one is replaced at once.
// Neither comes back on another day. Everything is kept in this browser.
import { useEffect, useMemo, useState } from 'react'
import type { Feed } from '../types'
import { loadBank, type Bank } from './byok'
import { wantedDomains } from './match'
import { wantedRoles } from './posts'
import type { Profile } from './profile'
import { RULES } from './rules'
import { applyProfile, money, rankStartups, STAGE_LABEL, type Startup } from './startups'
import { noDashes } from './tailor'
import { termRe } from './tailorRules'
import { daysSince, followUpDraft, followUpsDue, type TrackerData } from './tracker'

export type DailyKind = 'followup' | 'job' | 'startup'

export interface DailyItem {
  key: string
  kind: DailyKind
  title: string
  sub: string
  href?: string
  jobId?: string
  company?: { id?: string; name: string }
  draft?: string
  trackedId?: string // follow-ups
}

export interface DailyState {
  day: string
  picks: DailyItem[]
  done: string[] // ticked today
  gone: Record<string, string> // key -> day it was ticked or skipped
}

export const emptyDaily = (): DailyState => ({ day: '', picks: [], done: [], gone: {} })
export const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

type Candidates = Record<DailyKind, DailyItem[]>

/** How many of each at most. */
const WANT: Record<DailyKind, number> = { followup: 3, job: 3, startup: 1 }

/** Today's list. Follow-ups first. */
export function plan(c: Candidates, s: DailyState, day: string): DailyState {
  const sameDay = s.day === day
  const done = sameDay ? s.done : []
  const old = sameDay ? s.picks : []
  const picks: DailyItem[] = []
  for (const kind of ['followup', 'job', 'startup'] as const) {
    const live = new Map(c[kind].map((i) => [i.key, i]))
    // Keep a ticked item as it was; drop one that has closed or gone from the feed.
    const kept = old.filter((p) => p.kind === kind).flatMap((p) => (done.includes(p.key) ? [p] : s.gone[p.key] ? [] : (live.get(p.key) ?? [])))
    const keys = new Set(kept.map((p) => p.key))
    const fresh = c[kind].filter((i) => !s.gone[i.key] && !keys.has(i.key))
    picks.push(...[...kept, ...fresh].slice(0, Math.max(WANT[kind], kept.length)))
  }
  return { day, picks, done, gone: s.gone }
}

export function tick(s: DailyState, key: string): DailyState {
  if (s.done.includes(key)) {
    const { [key]: _, ...gone } = s.gone // unticked by mistake
    return { ...s, done: s.done.filter((k) => k !== key), gone }
  }
  return { ...s, done: [...s.done, key], gone: { ...s.gone, [key]: s.day } }
}

export const skip = (s: DailyState, key: string): DailyState => ({ ...s, picks: s.picks.filter((p) => p.key !== key), done: s.done.filter((k) => k !== key), gone: { ...s.gone, [key]: s.day } })

// ---------- candidates ----------

/** Jobs saved in the last three weeks and not applied to yet, still open, oldest first. */
function jobItems(feed: Feed, tracker: TrackerData, now: Date): DailyItem[] {
  const open = new Map(feed.jobs.map((j) => [j.id, j]))
  return Object.values(tracker.items)
    .filter((t) => t.stage === 'saved' && open.has(t.id) && (daysSince(t.added_at, now) ?? 0) <= 21)
    .sort((a, b) => a.added_at.localeCompare(b.added_at))
    .map((t) => {
      const days = daysSince(t.added_at, now) ?? 0
      return {
        key: `job:${t.id}`,
        kind: 'job',
        title: `Apply: ${t.title}`,
        sub: `${t.company} · saved ${days < 1 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`}`,
        jobId: t.id,
        company: { id: open.get(t.id)!.company_id, name: t.company },
      }
    })
}

/** A short first message to a founder. Facts come from the startup's entry and the project
 *  bank; what we don't know stays in [brackets]. */
export function startupDraft(s: Startup, name: string, bank: Bank | null, role = ''): string {
  const about = `${s.one_liner ?? ''} ${(s.tags ?? []).join(' ')}`
  const fit = (fits: string[] = []) => fits.filter((f) => termRe(f).test(about)).length
  const pitch = [...(bank?.summaries ?? [])].sort((a, b) => fit(b.fits) - fit(a.fits))[0]?.text
  const round = s.rounds?.[0]
  const source = round?.sources?.[0]?.publisher
  const hook = round?.amount_text && source ? `I read in ${source} that ${s.name} raised ${round.amount_text}. ` : ''
  const what = s.one_liner ? `What you are building ("${s.one_liner.replace(/\.$/, '')}") caught my eye because [your reason].` : `I came across ${s.name} and [what caught your eye].`
  return noDashes(
    [
      `Hi ${s.founders?.[0]?.name.split(' ')[0] ?? '[name]'},`,
      `${hook}${what}`,
      pitch ? `About me: ${pitch.replace(/\*\*/g, '')}` : '[One line on what you have built, with a number.]',
      `Are you looking for ${role ? `someone for a role like ${role}` : 'someone like me'}, even part-time or as an intern? I'd be glad to show you my work: [link].`,
      `Thanks,\n${name || '[your name]'}`,
    ].join('\n\n'),
  )
}

function startupItems(list: Startup[], profile: Profile, bank: Bank | null): DailyItem[] {
  const wanted = wantedDomains(profile).map((k) => RULES.domains[k].pattern)
  const fits = (s: Startup) => wanted.some((re) => re.test(`${s.name} ${s.one_liner ?? ''} ${(s.tags ?? []).join(' ')}`))
  const ranked = rankStartups(applyProfile(list, profile), profile).filter((s) => s.hidden)
  return [...ranked.filter(fits), ...ranked.filter((s) => !fits(s))].map((s) => ({
    key: `startup:${s.id}`,
    kind: 'startup',
    title: `Write to ${s.name}`,
    sub: [s.one_liner, s.stage && (STAGE_LABEL[s.stage] ?? s.stage), money(s.total_raised_usd), s.team_size && `${s.team_size} people`].filter(Boolean).join(' · '),
    href: s.website,
    company: { id: s.id.includes('.') ? s.id : undefined, name: s.name },
    draft: startupDraft(s, profile.name, bank, wantedRoles(profile)[0]),
  }))
}

function followItems(tracker: TrackerData, name: string, now: Date): DailyItem[] {
  return followUpsDue(tracker, now).map((it) => ({
    // The date makes the next follow-up on the same application a new item.
    key: `follow:${it.id}:${(it.followed_up_at ?? it.applied_at ?? '').slice(0, 10)}`,
    kind: 'followup',
    title: `Follow up: ${it.title}`,
    sub: `${it.company} · applied ${daysSince(it.applied_at, now)} days ago`,
    company: { name: it.company },
    draft: followUpDraft(it, name),
    trackedId: it.id,
  }))
}

export interface DailySources {
  feed: Feed
  tracker: TrackerData
  startups: Startup[]
  profile: Profile | null
  now: Date
}

export function candidates(d: DailySources, bank: Bank | null): Candidates {
  return {
    followup: followItems(d.tracker, d.profile?.name ?? '', d.now),
    job: jobItems(d.feed, d.tracker, d.now),
    startup: d.profile ? startupItems(d.startups, d.profile, bank) : [],
  }
}

// ---------- storage ----------

const KEY = 'jobscoop:daily'

function read(): DailyState {
  try {
    const kept = { ...emptyDaily(), ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<DailyState>) }
    return { ...kept, picks: kept.picks.filter((p) => p.kind in WANT) } // older versions also listed opportunities
  } catch {
    return emptyDaily()
  }
}

export function useDaily(d: DailySources) {
  const [state, setState] = useState(read)
  const c = useMemo(() => candidates(d, loadBank()), [d])
  const today = useMemo(() => plan(c, state, dayOf(d.now)), [c, state, d.now])
  // Save the picks as soon as they are made, so a later visit today shows the same ones.
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(today)), [today])
  return { today, tick: (key: string) => setState(tick(today, key)), skip: (key: string) => setState(skip(today, key)) }
}
