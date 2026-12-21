import { Sunrise } from 'lucide-react'
import { PAGES, type Page } from '../routes'

const MOBILE: Page[] = ['today', 'jobs', 'startups', 'tracker', 'profile']

export function Sidebar({ page }: { page: Page }) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r border-mist bg-haze/60 px-3 py-5 md:flex">
      <a href="#/today" className="mb-6 flex items-center gap-2 px-3 font-display text-xl font-bold">
        <Sunrise className="size-6 text-dawn" aria-hidden />
        Earlybird
      </a>
      <nav className="flex flex-1 flex-col gap-0.5" aria-label="Sections">
        {PAGES.map(({ id, label, icon: Icon, ready }) => (
          <a
            key={id}
            href={`#/${id}`}
            aria-current={page === id ? 'page' : undefined}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-[15px] transition-colors ${
              page === id ? 'bg-card font-bold text-ink shadow-[0_0_0_1px_var(--color-mist)]' : 'text-slate hover:bg-card/70'
            } ${id === 'profile' ? 'mt-auto' : ''}`}
          >
            <Icon className="size-[18px]" aria-hidden />
            <span className="flex-1">{label}</span>
            {!ready && <span className="text-xs text-slate/70">soon</span>}
          </a>
        ))}
      </nav>
    </aside>
  )
}

export function BottomNav({ page }: { page: Page }) {
  return (
    <nav
      aria-label="Sections"
      className="fixed inset-x-0 bottom-0 z-10 flex border-t border-mist bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      {PAGES.filter((p) => MOBILE.includes(p.id)).map(({ id, label, icon: Icon }) => (
        <a
          key={id}
          href={`#/${id}`}
          aria-current={page === id ? 'page' : undefined}
          className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] ${page === id ? 'text-ink' : 'text-slate'}`}
        >
          <Icon className={`size-5 ${page === id ? 'text-dawn' : ''}`} aria-hidden />
          {label}
        </a>
      ))}
    </nav>
  )
}
