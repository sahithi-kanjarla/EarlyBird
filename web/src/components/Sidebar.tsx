import { FlaskConical, Menu, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { sinceLabel } from '../lib/fresh'
import { PAGES, type Page } from '../routes'
import { Logo } from './Logo'
import { cx } from '../lib/cx'

export interface NavInfo {
  page: Page
  counts: Partial<Record<Page, number>>
  feed?: { generatedAt: string; companies: number; sample: boolean }
  now: Date
}

function NavLink({ id, info, onNavigate }: { id: Page; info: NavInfo; onNavigate?: () => void }) {
  const p = PAGES.find((x) => x.id === id)!
  const active = info.page === id
  const soon = p.group === 'soon'
  const count = info.counts[id]
  return (
    <a
      href={`#/${id}`}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cx(
        'group flex h-9 items-center gap-3 rounded-lg px-3 text-sm transition-colors',
        active ? 'bg-white/10 font-semibold text-white' : soon ? 'text-white/40 hover:bg-white/5 hover:text-white/60' : 'font-medium text-[#c9c6ef] hover:bg-white/5 hover:text-white',
      )}
    >
      <p.icon className={cx('size-[18px] shrink-0', active ? 'text-brand-hi' : soon ? 'text-white/35' : 'text-[#9d99d6] group-hover:text-white')} aria-hidden />
      <span className="flex-1 truncate">{p.label}</span>
      {soon ? (
        <span className="text-[11px] font-medium text-white/35">Soon</span>
      ) : count !== undefined && count > 0 ? (
        <span className={cx('min-w-6 rounded-md px-1.5 text-center text-xs font-semibold tabular-nums', id === 'jobs' ? 'bg-fresh text-white' : 'bg-white/10 text-[#c9c6ef]')}>
          {count}
        </span>
      ) : null}
    </a>
  )
}

function FeedStatus({ info }: { info: NavInfo }) {
  if (!info.feed) return null
  const { sample, generatedAt, companies } = info.feed
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-white">
        {sample ? (
          <FlaskConical className="size-4 text-[#9d99d6]" aria-hidden />
        ) : (
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#34d399]/50" />
            <span className="relative inline-flex size-2 rounded-full bg-[#34d399]" />
          </span>
        )}
        {sample ? 'Sample data' : 'Live feed'}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-[#a9a6d6]">
        {sample ? (
          <>
            Fictional jobs for a preview. Run <code className="font-medium text-white">python -m pipeline jobs</code> for real ones.
          </>
        ) : (
          <>
            Checked {sinceLabel(generatedAt, info.now)} across {companies} companies.
          </>
        )}
      </p>
    </div>
  )
}

function SidebarBody({ info, onNavigate }: { info: NavInfo; onNavigate?: () => void }) {
  return (
    <>
      <nav aria-label="Sections" className="flex flex-1 flex-col gap-6 overflow-y-auto px-3 pt-2">
        <div className="space-y-0.5">
          {PAGES.filter((p) => p.group === 'main').map((p) => (
            <NavLink key={p.id} id={p.id} info={info} onNavigate={onNavigate} />
          ))}
        </div>
        <div>
          <p className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-white/35 uppercase">Coming next</p>
          <div className="space-y-0.5">
            {PAGES.filter((p) => p.group === 'soon').map((p) => (
              <NavLink key={p.id} id={p.id} info={info} onNavigate={onNavigate} />
            ))}
          </div>
        </div>
      </nav>
      <div className="space-y-3 p-3">
        <FeedStatus info={info} />
        <NavLink id="profile" info={info} onNavigate={onNavigate} />
      </div>
    </>
  )
}

export function Sidebar({ info }: { info: NavInfo }) {
  return (
    <div className="hidden w-[248px] shrink-0 bg-brand-deep lg:block">
      <aside className="sticky top-0 flex h-dvh flex-col">
        <a href="#/today" className="flex h-16 items-center px-5" aria-label="JobScoop home">
          <Logo tone="light" />
        </a>
        <SidebarBody info={info} />
      </aside>
    </div>
  )
}

/** Phones and tablets: a top bar with a menu button that opens the same side panel as a drawer. */
export function MobileBar({ info, open, setOpen }: { info: NavInfo; open: boolean; setOpen: (o: boolean) => void }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [open, setOpen])

  return (
    <>
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-surface/90 px-3 backdrop-blur lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          aria-expanded={open}
          className="grid size-10 place-items-center rounded-lg text-ink-2 hover:bg-subtle"
        >
          <Menu className="size-5" />
        </button>
        <a href="#/today" aria-label="JobScoop home">
          <Logo />
        </a>
        {info.feed?.sample && (
          <span className="ml-auto rounded-md border border-line px-2 py-0.5 text-[11px] font-medium text-muted">Sample data</span>
        )}
      </header>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="animate-fade absolute inset-0 bg-brand/30 backdrop-blur-[2px]" onClick={() => setOpen(false)} aria-hidden />
          <aside role="dialog" aria-modal="true" aria-label="Menu" className="animate-drawer-left absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] flex-col bg-brand-deep shadow-pop">
            <div className="flex h-14 items-center justify-between pr-2 pl-4">
              <Logo tone="light" />
              <button ref={closeRef} type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="grid size-10 place-items-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white">
                <X className="size-5" />
              </button>
            </div>
            <SidebarBody info={info} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}
    </>
  )
}
