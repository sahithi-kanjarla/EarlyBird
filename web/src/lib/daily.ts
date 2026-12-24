// "Today for you": about five things to do today, picked from the profile. The picks stay the
// same all day. A ticked item stays until midnight; a skipped one is replaced at once.
// Neither comes back on another day. Everything is kept in this browser.
import { useEffect, useMemo, useState } from 'react'
import type { CompanyInfo, Feed, Job } from '../types'
import { loadBank, type Bank } from './byok'
import { hoursAgo } from './fresh'
import { wantedDomains } from './match'
import { canEnter, closingSoon, daysLeft, isList, isNew, KIND_LABEL, nextDate, rankOpportunities, shortDate, statusAt, type Opportunity } from './opportunities'
import type { Profile } from './profile'
import { sortJobs, type Scored } from './rank'
import { RULES } from './rules'
import { applyProfile, money, rankStartups, STAGE_LABEL, type Startup } from './startups'
import { noDashes } from './tailor'
import { termRe } from './tailorRules'
import { daysSince, followUpDraft, followUpsDue, type TrackerData } from './tracker'

export type DailyKind = 'followup' | 'job' | 'startup' | 'opportunity'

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

/** Today's list. Follow-ups first; with one due there is one opportunity, else two. */
export function plan(c: Candidates, s: DailyState, day: string): DailyState {
  const sameDay = s.day === day
  const done = sameDay ? s.done : []
  const old = sameDay ? s.picks : []
  const follow = old.filter((p) => p.kind === 'followup').length || c.followup.filter((i) => !s.gone[i.key]).length
  const want: Record<DailyKind, number> = { followup: 2, job: 2, startup: 1, opportunity: follow ? 1 : 2 }
  const picks: DailyItem[] = []
  for (const kind of ['followup', 'job', 'startup', 'opportunity'] as const) {
    const live = new Map(c[kind].map((i) => [i.key, i]))
    // Keep a ticked item as it was; drop one that has closed or gone from the feed.
    const kept = old.filter((p) => p.kind === kind).flatMap((p) => (done.includes(p.key) ? [p] : s.gone[p.key] ? [] : (live.get(p.key) ?? [])))
    const keys = new Set(kept.map((p) => p.key))
    const fresh = c[kind].filter((i) => !s.gone[i.key] && !keys.has(i.key))
    picks.push(...[...kept, ...fresh].slice(0, Math.max(want[kind], kept.length)))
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

function jobItems(feed: Feed, scored: Map<string, Scored>, hidden: Set<string>, tracker: TrackerData, now: Date): DailyItem[] {
  const good = feed.jobs.filter((j) => scored.get(j.id)?.match?.ok && !hidden.has(j.id) && (tracker.items[j.id]?.stage ?? 'saved') === 'saved')
  const recent = (j: Job) => (hoursAgo(j, now) ?? 999) < 72
  const sorted = sortJobs(good, scored, 'match')
  return [...sorted.filter(recent), ...sorted.filter((j) => !recent(j))].slice(0, 40).map((j) => {
    const c: CompanyInfo | undefined = feed.companies[j.company_id]
    const name = c?.name ?? j.company_id
    return {
      key: `job:${j.id}`,
      kind: 'job',
      title: `Apply: ${j.title}`,
      sub: [name, j.locations[0]?.replace(/, India$/, ''), `${scored.get(j.id)!.match!.score}% match`].filter(Boolean).join(' · '),
      jobId: j.id,
      company: { id: j.company_id, name },
    }
  })
}

/** A short first message to a founder. Facts come from the startup's entry and the project
 *  bank; what we don't know stays in [brackets]. */
export function startupDraft(s: Startup, name: string, bank: Bank | null): string {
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
      `Are you looking for an engineer, even part-time or as an intern? I'd be glad to show you my work: [link].`,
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
    draft: startupDraft(s, profile.name, bank),
  }))
}

function opportunityItems(list: Opportunity[], profile: Profile, now: Date): DailyItem[] {
  const open = list.filter((o) => (o.kind !== 'hiring' || closingSoon(o, now)) && !['issue', 'paper', 'talk'].includes(o.kind) && !isList(o) && canEnter(o, profile) && ['open', 'upcoming', 'unknown'].includes(statusAt(o, now)))
  const ranked = rankOpportunities(open, profile, now)
  // Not two of the same kind in a row, so the pair is a real choice.
  const first = new Map<string, Opportunity>()
  for (const o of ranked) if (!first.has(o.kind)) first.set(o.kind, o)
  const mixed = [...first.values(), ...ranked.filter((o) => first.get(o.kind) !== o)]
  return mixed.map((o) => {
    const next = nextDate(o, now)
    const left = daysLeft(o, now)
    const date = closingSoon(o, now) ? (left ? `${left} days left` : 'closes today') : next ? `${next.label} ${shortDate(next.at)}` : isNew(o, now) ? 'new' : ''
    return { key: `opp:${o.id}`, kind: 'opportunity', title: o.name, sub: [KIND_LABEL[o.kind], date, o.pay].filter(Boolean).join(' · '), href: o.url }
  })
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
  scored: Map<string, Scored>
  hidden: Set<string>
  tracker: TrackerData
  startups: Startup[]
  opportunities: Opportunity[]
  profile: Profile
  now: Date
}

export function candidates(d: DailySources, bank: Bank | null): Candidates {
  return {
    followup: followItems(d.tracker, d.profile.name, d.now),
    job: jobItems(d.feed, d.scored, d.hidden, d.tracker, d.now),
    startup: startupItems(d.startups, d.profile, bank),
    opportunity: opportunityItems(d.opportunities, d.profile, d.now),
  }
}

// ---------- storage ----------

const KEY = 'jobscoop:daily'

function read(): DailyState {
  try {
    return { ...emptyDaily(), ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<DailyState>) }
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
