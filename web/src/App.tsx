import { CircleAlert } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { JobDrawer } from './components/JobDrawer'
import { Notices } from './components/Notices'
import { UndoToast } from './components/NotForMe'
import { MobileBar, Sidebar, type NavInfo } from './components/Sidebar'
import { Card } from './components/ui'
import { isFresh } from './lib/fresh'
import { useLearned } from './lib/learn'
import { describe, useNotForMe, type HiddenJobs, type NotForMeItem } from './lib/notForMe'
import { useProfile } from './lib/profile'
import { useNews } from './lib/news'
import { useOpportunities } from './lib/opportunities'
import { useStartups } from './lib/startups'
import { addStartupFacts } from './lib/match'
import { scoreAll } from './lib/rank'
import { useStoredSet, type StoredSet } from './lib/store'
import { Jobs } from './pages/Jobs'
import { Guide } from './pages/Guide'
import { Posts } from './pages/Posts'
import { Privacy } from './pages/Privacy'
import { Profile } from './pages/Profile'
import { News } from './pages/News'
import { Programs } from './pages/Programs'
import { Startups } from './pages/Startups'
import { Today } from './pages/Today'
import { PAGES, parseRoute, type Page } from './routes'
import { AnswerQuestions } from './components/AnswerQuestions'
import { AutoDrafts } from './components/AutoDrafts'
import { ApplyPrompt } from './components/ApplyPrompt'
import { feedId, pullRecords } from './lib/helper'
import { readPosting } from './lib/postings'
import { keepRecord, noteApplied } from './lib/vault'
import { applyEvents, fetchEvents, readLink, saveLink, type Change } from './lib/inbox'
import { saveMailJobs, useMailJobs } from './lib/mailJobs'
import { notifyMail, notifyNew } from './lib/notify'
import { move, rememberApplyClick, syncSaved, takePendingApply, useTracker, type JobSnapshot } from './lib/tracker'
import { Group } from './pages/Group'
import { MailAlerts } from './pages/MailAlerts'
import { Tracker } from './pages/Tracker'
import { useSync } from './lib/useSync'
import type { Feed, Job } from './types'
import { useFeed } from './useFeed'

/** Pages that work without the jobs file show at once, even when it is slow or fails to load. */
const NO_JOBS: Feed = { generated_at: '', window_days: 0, count: 0, companies: {}, jobs: [] }
const NEED_JOBS: Page[] = ['jobs', 'alerts', 'tracker']

/** Saving teaches the matcher "more like this". */
function learning(set: StoredSet, feed: Feed | null, record: ReturnType<typeof useLearned>['record'], delta: 1 | -1): StoredSet {
  return {
    ...set,
    toggle: (id: string) => {
      const job = feed?.jobs.find((j) => j.id === id)
      if (job && !set.items.has(id)) record(job, feed!.companies[job.company_id], delta)
      set.toggle(id)
    },
  }
}

function Loading() {
  return (
    <div className="space-y-6" aria-label="Loading jobs">
      <div className="h-9 w-80 max-w-full animate-pulse rounded-lg bg-line/70" />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[116px] animate-pulse rounded-xl bg-line/50" />
        ))}
      </div>
      <div className="h-96 animate-pulse rounded-xl bg-line/40" />
    </div>
  )
}

export default function App() {
  const [hash, setHash] = useState(() => window.location.hash)
  const [menu, setMenu] = useState(false)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('jobscoop:sidebar') === 'collapsed')
  const [openId, setOpenId] = useState<string | null>(null)
  const feed = useFeed()
  const savedSet = useStoredSet('jobscoop:saved', 'earlybird:saved')
  const hiddenSet = useStoredSet('jobscoop:hidden', 'earlybird:hidden')
  const profileStore = useProfile()
  const learned = useLearned()
  const notForMe = useNotForMe()
  const startups = useStartups()
  const opportunities = useOpportunities()
  const news = useNews()
  const tracker = useTracker()
  const mail = useMailJobs()
  const updateTracker = tracker.update
  const [undo, setUndo] = useState<NotForMeItem | null>(null)
  const [askApplied, setAskApplied] = useState<JobSnapshot | null>(null)
  const [now, setNow] = useState(() => new Date())
  const route = parseRoute(hash)
  const page = PAGES.find((p) => p.id === route.page)!

  // Remember the sidebar choice; "[" toggles it.
  useEffect(() => {
    localStorage.setItem('jobscoop:sidebar', collapsed ? 'collapsed' : 'open')
  }, [collapsed])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement
      if (e.key === '[' && !typing && !e.metaKey && !e.ctrlKey) setCollapsed((c) => !c)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    const onHash = () => {
      setHash(window.location.hash)
      setOpenId(null)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    document.title = route.page === 'today' ? 'JobScoop' : `${page.label} · JobScoop`
  }, [route.page, page.label])

  const openJob = useCallback((j: Job) => setOpenId(j.id), [])
  const closeJob = useCallback(() => setOpenId(null), [])
  const closeUndo = useCallback(() => setUndo(null), [])

  // The feed, with company facts from the startups list filled in (stage, size, home, YC batch).
  const startupList = startups.status === 'ready' && !startups.sample ? startups.data.startups : null
  const rawFeed = feed.status === 'ready' ? feed.feed : null
  const readyFeed = useMemo(() => (rawFeed ? { ...rawFeed, companies: addStartupFacts(rawFeed.companies, startupList ?? []) } : null), [rawFeed, startupList])
  const sample = feed.status === 'ready' && feed.sample
  const ready = useMemo(() => (readyFeed ? { feed: readyFeed, sample } : null), [readyFeed, sample])
  const saved = useMemo(() => learning(savedSet, readyFeed, learned.record, 1), [savedSet, readyFeed, learned.record])
  // "Not for me": the reason is kept with the job, and moves similar jobs down (lib/notForMe.ts).
  const hidden = useMemo<HiddenJobs>(
    () => ({
      items: notForMe.ids,
      store: notForMe,
      hide: (id, reason) => {
        const job = readyFeed?.jobs.find((j) => j.id === id)
        if (!job) return
        const item = describe(job, readyFeed!.companies[job.company_id], reason, new Date())
        notForMe.add(item)
        setUndo(item)
      },
    }),
    [notForMe, readyFeed],
  )
  // Jobs hidden before reasons existed: move them over once, without a reason.
  const { items: oldHidden, clear: clearOld } = hiddenSet
  useEffect(() => {
    if (!readyFeed || !oldHidden.size) return
    for (const j of readyFeed.jobs) if (oldHidden.has(j.id)) notForMe.add(describe(j, readyFeed.companies[j.company_id], null, new Date()))
    clearOld()
  }, [readyFeed, oldHidden, clearOld, notForMe])
  // Scores change with the profile, what was learned and the hour, not every minute.
  const hourKey = Math.floor(now.getTime() / 3_600_000)
  const scored = useMemo(
    () => scoreAll(readyFeed?.jobs ?? [], readyFeed?.companies ?? {}, profileStore.profile, learned.weights, new Date(hourKey * 3_600_000), notForMe.items),
    [readyFeed, profileStore.profile, learned.weights, hourKey, notForMe.items],
  )
  // Tracker: saved jobs appear in its Saved column; it keeps a copy of each job.
  const snapshots = useMemo(() => {
    const m = new Map<string, JobSnapshot>()
    for (const j of readyFeed?.jobs ?? []) {
      const company = readyFeed?.companies[j.company_id]?.name ?? j.company_id
      m.set(j.id, {
        id: j.id,
        title: j.title,
        company,
        apply_url: j.apply_url,
        location: j.locations?.slice(0, 2).join(', '),
      })
    }
    return m
  }, [readyFeed])
  useEffect(() => {
    if (readyFeed) tracker.update((t) => syncSaved(t, savedSet.items, snapshots, new Date()))
  }, [readyFeed, savedSet.items, snapshots, tracker])

  // "Did you apply?": remember a click on any job's Apply link, ask when the tab is back.
  useEffect(() => {
    const byUrl = new Map([...snapshots.values()].map((s) => [s.apply_url, s]))
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a')
      const s = a ? byUrl.get(a.getAttribute('href') ?? '') : undefined
      if (s && (tracker.data.items[s.id]?.stage ?? 'saved') === 'saved') rememberApplyClick(s, new Date())
    }
    const onBack = () => {
      if (document.visibilityState !== 'visible') return
      const p = takePendingApply(new Date())
      if (p) setAskApplied(p)
    }
    document.addEventListener('click', onClick, true)
    document.addEventListener('visibilitychange', onBack)
    window.addEventListener('focus', onBack)
    return () => {
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('visibilitychange', onBack)
      window.removeEventListener('focus', onBack)
    }
  }, [snapshots, tracker.data.items])

  // Applications the user marked in the Apply Helper: keep what was sent, and move the job to
  // Applied. Asked on load and whenever the tab is back.
  const latest = useRef({ snapshots, tracked: tracker.data.items })
  useEffect(() => {
    latest.current = { snapshots, tracked: tracker.data.items }
  }, [snapshots, tracker.data.items])
  const feedReady = !!readyFeed
  useEffect(() => {
    if (!feedReady) return
    let busy = false
    const pull = async () => {
      if (busy || document.visibilityState !== 'visible') return
      busy = true
      try {
        await pullRecords(async (r) => {
          const { snapshots: known, tracked } = latest.current
          const id = feedId(r.id, [...known.keys(), ...Object.keys(tracked)])
          const s = known.get(id) ?? { id, title: r.title, company: r.company, apply_url: r.applyUrl }
          const posting = r.description ? null : await readPosting(id)
          await keepRecord({ ...r, id, title: s.title, company: s.company, description: r.description || (posting?.state === 'open' ? posting.text : '') }, new Date())
          updateTracker((t) => ((t.items[id]?.stage ?? 'saved') === 'saved' ? move(t, id, 'applied', new Date(r.appliedAt), s) : t))
          setAskApplied((a) => (a?.id === id ? null : a))
          takePendingApply(new Date(), 0, id)
        })
      } catch (e) {
        console.warn('Apply Helper:', (e as Error).message)
      } finally {
        busy = false
      }
    }
    void pull()
    window.addEventListener('focus', pull)
    document.addEventListener('visibilitychange', pull)
    return () => {
      window.removeEventListener('focus', pull)
      document.removeEventListener('visibilitychange', pull)
    }
  }, [feedReady, updateTracker])

  // Gmail tracking: read the user's Apps Script events on load, on return (30+ min) and right after linking.
  useEffect(() => {
    let last = 0
    const sync = async (force = false) => {
      const link = readLink()
      if (!link || (!force && Date.now() - last < 30 * 60_000)) return
      last = Date.now()
      try {
        const data = await fetchEvents(link.url)
        saveLink({ ...link, checked_at: new Date().toISOString(), scanned_at: data.scanned_at, version: data.version, error: undefined })
        saveMailJobs(data.alerts)
        let changes: Change[] = []
        updateTracker((t) => {
          const r = applyEvents(t, data.events)
          changes = r.changes
          return r.data
        })
        setTimeout(() => notifyMail(changes), 0)
      } catch (e) {
        saveLink({ ...link, error: (e as Error).message })
      }
    }
    const onFocus = () => void sync()
    const onLinked = () => void sync(true)
    void sync(true)
    window.addEventListener('focus', onFocus)
    window.addEventListener('jobscoop:gmail', onLinked)
    return () => {
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('jobscoop:gmail', onLinked)
    }
  }, [updateTracker])

  // Browser notification for strong new matches (if turned on), when the feed (re)loads.
  useEffect(() => {
    if (ready && !ready.sample) notifyNew(ready.feed.jobs, scored, new Date(), (j) => ready.feed.companies[j.company_id]?.name ?? j.company_id)
  }, [ready, scored])

  // Optional: the user's own Google Drive. After the effects above, so it sees the tracker in step.
  const sync = useSync({ profile: profileStore, saved: savedSet, tracker, ready: feedReady })

  const nav: NavInfo = {
    page: route.page,
    now,
    counts: {
      jobs: ready ? ready.feed.jobs.filter((j) => isFresh(j, 24, now) && !hidden.items.has(j.id) && scored.get(j.id)?.match?.ok !== false).length : undefined,
      alerts: mail.jobs.filter((j) => !mail.dismissed.has(j.id)).length || undefined,
      tracker: Object.values(tracker.data.items).filter((t) => t.stage !== 'rejected').length || undefined,
    },
    feed: ready ? { generatedAt: ready.feed.generated_at, companies: Object.keys(ready.feed.companies).length, sample: ready.sample } : undefined,
  }

  let body: React.ReactNode
  // These pages need no jobs, so they also work when the feed does not load.
  if (route.page === 'help') body = <Guide />
  else if (route.page === 'privacy') body = <Privacy sync={sync} />
  else if (route.page === 'profile') body = <Profile store={profileStore} learned={learned} sync={sync} />
  else if (feed.status === 'loading' && NEED_JOBS.includes(route.page)) {
    body = <Loading />
  } else if (feed.status === 'error' && NEED_JOBS.includes(route.page)) {
    body = (
      <Card className="max-w-xl p-6">
        <div className="flex items-center gap-2 text-ink">
          <CircleAlert className="size-5" aria-hidden />
          <h1 className="text-lg font-semibold">We couldn't load the jobs</h1>
        </div>
        <p className="mt-2 text-sm text-muted">Check your internet connection and try again. If it keeps happening, the site itself has a problem ({feed.message}).</p>
        <button type="button" onClick={() => window.location.reload()} className="mt-4 h-10 rounded-lg bg-ink px-4 text-sm font-semibold text-white">
          Try again
        </button>
      </Card>
    )
  } else {
    const props = {
      feed: readyFeed ?? NO_JOBS,
      feedStatus: feed.status,
      now,
      saved,
      hidden,
      openJob,
      profile: profileStore.profile,
      scored,
      startups,
      opportunities,
      news,
      tracker,
    }
    if (route.page === 'today') body = <Today {...props} />
    else if (route.page === 'posts') body = <Posts {...props} />
    else if (route.page === 'alerts') body = <MailAlerts {...props} mail={mail} profileStore={profileStore} />
    else if (route.page === 'jobs') body = <Jobs key={hash} {...props} initial={route.filters} />
    else if (route.page === 'startups') body = <Startups {...props} profileStore={profileStore} />
    else if (route.page === 'programs') body = <Programs {...props} />
    else if (route.page === 'news') body = <News {...props} />
    else if (route.page === 'group') body = <Group {...props} />
    else body = <Tracker key={hash} {...props} initial={route.filters.show === 'saved' ? 'saved' : 'all'} />
  }

  const open = ready && openId ? (ready.feed.jobs.find((j) => j.id === openId) ?? null) : null

  return (
    <div className="flex min-h-dvh">
      <Sidebar info={nav} collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileBar info={nav} open={menu} setOpen={setMenu} />
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-10">{body}</main>
      </div>
      <JobDrawer
        job={open}
        company={open ? ready?.feed.companies[open.company_id] : undefined}
        now={now}
        saved={open ? saved.items.has(open.id) : false}
        onSave={() => open && saved.toggle(open.id)}
        onHide={route.page === 'tracker' || !open ? undefined : (reason) => hidden.hide(open.id, reason)}
        onClose={closeJob}
        scored={open ? scored.get(open.id) : undefined}
        skills={profileStore.profile?.skills}
      />
      {route.answersFor && <AnswerQuestions key={route.answersFor} id={route.answersFor} onClose={() => (window.location.hash = '#/tracker')} />}
      <AutoDrafts />
      <Notices sync={sync} onProfile={route.page === 'profile'} />
      {undo && <UndoToast item={undo} onClose={closeUndo} onUndo={() => (notForMe.remove(undo.id), setUndo(null))} />}
      {askApplied && (
        <ApplyPrompt
          job={askApplied}
          onYes={() => {
            tracker.update((t) => move(t, askApplied.id, 'applied', new Date(), askApplied))
            void noteApplied(askApplied, new Date()).catch(() => undefined)
            setAskApplied(null)
          }}
          onNo={() => setAskApplied(null)}
        />
      )}
    </div>
  )
}
