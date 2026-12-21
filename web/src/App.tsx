const TABS = ['Today', 'Jobs', 'Startups', 'Opportunities', 'Tech news', 'Tracker', 'Profile']

export default function App() {
  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center gap-6 overflow-x-auto px-4 py-3">
          <span className="font-semibold">Earlybird</span>
          <nav className="flex gap-4 text-sm text-stone-500">
            {TABS.map((tab) => (
              <span key={tab} className="whitespace-nowrap">
                {tab}
              </span>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-10">
        <h1 className="text-2xl font-semibold">Fresh jobs, straight from careers pages.</h1>
        <p className="mt-2 text-stone-600">
          Skeleton only. The jobs feed arrives in Phase 2, once the Phase 1 pipeline writes
          <code className="mx-1 rounded bg-stone-200 px-1">data/jobs.json</code>.
        </p>
      </main>
    </div>
  )
}
