import { useEffect, useState } from 'react'
import { BottomNav, Sidebar } from './components/Nav'
import { PAGES, type Page } from './routes'
import { useStoredSet } from './lib/store'
import { Jobs } from './pages/Jobs'
import { Today } from './pages/Today'
import { useFeed } from './useFeed'

function readRoute(): { page: Page; saved: boolean } {
  const [path, query] = window.location.hash.replace(/^#\/?/, '').split('?')
  const page = (PAGES.find((p) => p.id === path)?.id ?? 'today') as Page
  return { page, saved: query === 'saved' }
}

const SOON: Record<string, string> = {
  startups: 'Recently funded startups, their open roles and founders, are on the way.',
  programs: 'GSoC, Outreachy, LFX and other paid programs with deadlines are on the way.',
  news: 'A short daily tech news digest is on the way.',
  tracker: 'Track saved, applied, interview and offer stages here. For now, use Saved on the Jobs page.',
  profile: 'Set your locations, roles and must-have companies here. For now, edit profile/profile.yaml.',
}

export default function App() {
  const [route, setRoute] = useState(readRoute)
  const feed = useFeed()
  const [saved, toggleSaved] = useStoredSet('earlybird:saved')
  const [hidden, toggleHidden] = useStoredSet('earlybird:hidden')
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    const onHash = () => {
      setRoute(readRoute())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const label = PAGES.find((p) => p.id === route.page)?.label
  useEffect(() => {
    document.title = route.page === 'today' ? 'Earlybird' : `${label} - Earlybird`
  }, [route.page, label])

  let body: React.ReactNode
  if (feed.status === 'loading') {
    body = <p className="text-slate">Loading jobs...</p>
  } else if (feed.status === 'error') {
    body = (
      <div className="max-w-xl rounded-xl border border-mist bg-card p-6">
        <h1 className="font-display text-xl font-bold">No job data yet</h1>
        <p className="mt-2 text-slate">
          {feed.message === 'missing'
            ? 'Fetch jobs first, then reload this page:'
            : `Couldn't load jobs (${feed.message}). Check the pipeline ran, then reload:`}
        </p>
        <code className="mt-3 block rounded-lg bg-haze px-3 py-2 text-sm">uv run python -m pipeline jobs</code>
      </div>
    )
  } else if (route.page === 'today' || route.page === 'jobs') {
    const props = { feed: feed.feed, now, saved, hidden, toggleSaved, toggleHidden }
    body = route.page === 'today' ? <Today {...props} /> : <Jobs key={String(route.saved)} {...props} startSaved={route.saved} />
  } else {
    body = (
      <div className="max-w-xl">
        <h1 className="font-display text-3xl font-bold">{label}</h1>
        <p className="mt-3 text-slate">{SOON[route.page]}</p>
      </div>
    )
  }

  return (
    <div className="flex min-h-dvh">
      <Sidebar page={route.page} />
      <main className="min-w-0 flex-1 px-4 pt-6 pb-24 sm:px-8 md:pb-10 lg:px-12">{body}</main>
      <BottomNav page={route.page} />
    </div>
  )
}
