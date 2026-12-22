import { FlaskConical, Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { cx } from '../lib/cx'
import { sinceLabel } from '../lib/fresh'
import { PAGES, type Page } from '../routes'
import { Logo, LogoMark } from './Logo'

export interface NavInfo {
  page: Page
  counts: Partial<Record<Page, number>>
  feed?: { generatedAt: string; companies: number; sample: boolean }
  now: Date
}

/** One section link. Collapsed: icon only, with the label as a tooltip. */
function NavLink({ id, info, collapsed, onNavigate }: { id: Page; info: NavInfo; collapsed?: boolean; onNavigate?: () => void }) {
  const p = PAGES.find((x) => x.id === id)!
  const active = info.page === id
  const soon = p.group === 'soon'
  const count = info.counts[id]
  const showCount = !soon && count !== undefined && count > 0
  return (
    <a
      href={`#/${id}`}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      aria-label={collapsed ? p.label : undefined}
      className={cx(
        'group/nav relative flex h-9 items-center rounded-lg text-sm transition-colors',
        collapsed ? 'justify-center' : 'gap-3 px-3',
        active ? 'bg-subtle font-semibold text-ink' : soon ? 'text-faint hover:bg-subtle/70 hover:text-muted' : 'font-medium text-ink-2 hover:bg-subtle/70 hover:text-ink',
      )}
    >
      {active && !collapsed && <span className="absolute top-2 bottom-2 -left-3 w-[3px] rounded-r-full bg-ink" aria-hidden />}
      <p.icon className={cx('size-[18px] shrink-0', active ? 'text-ink' : soon ? 'text-faint' : 'text-muted group-hover/nav:text-ink-2')} aria-hidden />
      {!collapsed && <span className="flex-1 truncate">{p.label}</span>}
      {!collapsed && soon && <span className="text-[11px] font-medium text-faint">Soon</span>}
      {!collapsed && showCount && (
        <span className={cx('min-w-6 rounded-md px-1.5 text-center text-xs font-semibold tabular-nums', id === 'jobs' ? 'bg-ink text-white' : 'bg-subtle text-muted group-aria-[current=page]/nav:bg-surface')}>
          {count}
        </span>
      )}
      {collapsed && showCount && id === 'jobs' && <span className="absolute top-1.5 right-2 size-1.5 rounded-full bg-ink" aria-hidden />}
      {collapsed && (
        <span className="pointer-events-none absolute left-full z-50 ml-3 rounded-md bg-ink px-2 py-1 text-xs font-medium whitespace-nowrap text-white opacity-0 shadow-pop transition-opacity group-hover/nav:opacity-100 group-focus-visible/nav:opacity-100">
          {p.label}
          {showCount ? ` · ${count}` : soon ? ' · soon' : ''}
        </span>
      )}
    </a>
  )
}

function FeedStatus({ info }: { info: NavInfo }) {
  if (!info.feed) return null
  const { sample, generatedAt, companies } = info.feed
  return (
    <div className="rounded-xl border border-line bg-canvas p-3.5">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
        {sample ? (
          <FlaskConical className="size-4 text-muted" aria-hidden />
        ) : (
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-ink/40" />
            <span className="relative inline-flex size-2 rounded-full bg-ink" />
          </span>
        )}
        {sample ? 'Sample data' : 'Live feed'}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted">
        {sample ? (
          <>
            Fictional jobs for a preview. Run <code className="font-medium text-ink-2">python -m pipeline jobs</code> for real ones.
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

function SidebarBody({ info, collapsed, onNavigate }: { info: NavInfo; collapsed?: boolean; onNavigate?: () => void }) {
  const group = (g: 'main' | 'soon') =>
    PAGES.filter((p) => p.group === g).map((p) => <NavLink key={p.id} id={p.id} info={info} collapsed={collapsed} onNavigate={onNavigate} />)
  return (
    <>
      <nav aria-label="Sections" className={cx('flex flex-1 flex-col gap-6 pt-3', collapsed ? 'px-3' : 'overflow-y-auto px-3')}>
        <div className="space-y-0.5">{group('main')}</div>
        {PAGES.some((p) => p.group === 'soon') && (
          <div>
            {collapsed ? (
              <div className="mx-2 mb-2 border-t border-line" aria-hidden />
            ) : (
              <p className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-faint uppercase">Coming next</p>
            )}
            <div className="space-y-0.5">{group('soon')}</div>
          </div>
        )}
      </nav>
      <div className="space-y-2 p-3">
        {!collapsed && <FeedStatus info={info} />}
        <NavLink id="profile" info={info} collapsed={collapsed} onNavigate={onNavigate} />
      </div>
    </>
  )
}

/** Desktop side panel. It can collapse to an icon rail; the choice is remembered. */
export function Sidebar({ info, collapsed, onToggle }: { info: NavInfo; collapsed: boolean; onToggle: () => void }) {
  const Toggle = collapsed ? PanelLeftOpen : PanelLeftClose
  return (
    <div className={cx('hidden shrink-0 border-r border-line bg-surface transition-[width] duration-200 lg:block', collapsed ? 'w-[72px]' : 'w-[256px]')}>
      <aside className="sticky top-0 flex h-dvh flex-col">
        <div className={cx('flex h-16 shrink-0 items-center border-b border-line', collapsed ? 'justify-center' : 'justify-between pr-3 pl-5')}>
          {!collapsed && (
            <a href="#/today" aria-label="JobScoop home" className="text-ink">
              <Logo className="h-[21px]" />
            </a>
          )}
          <button
            type="button"
            onClick={onToggle}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={`${collapsed ? 'Expand' : 'Collapse'} sidebar  [`}
            className="group/t grid size-9 place-items-center rounded-lg text-muted hover:bg-subtle hover:text-ink"
          >
            {collapsed ? (
              <>
                <LogoMark className="h-[18px] text-ink group-hover/t:hidden" />
                <Toggle className="hidden size-[18px] group-hover/t:block" />
              </>
            ) : (
              <Toggle className="size-[18px]" />
            )}
          </button>
        </div>
        <SidebarBody info={info} collapsed={collapsed} />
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
      <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-line bg-surface/90 px-2 backdrop-blur lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          aria-expanded={open}
          className="grid size-10 place-items-center rounded-lg text-ink-2 hover:bg-subtle"
        >
          <Menu className="size-5" />
        </button>
        <a href="#/today" aria-label="JobScoop home" className="text-ink">
          <Logo className="h-[19px]" />
        </a>
        {info.feed?.sample && (
          <span className="mr-1 ml-auto rounded-md border border-line px-2 py-0.5 text-[11px] font-medium text-muted">Sample data</span>
        )}
      </header>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="animate-fade absolute inset-0 bg-ink/25 backdrop-blur-[2px]" onClick={() => setOpen(false)} aria-hidden />
          <aside role="dialog" aria-modal="true" aria-label="Menu" className="animate-drawer-left absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] flex-col bg-surface shadow-pop">
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-line pr-2 pl-5">
              <span className="text-ink">
                <Logo className="h-[19px]" />
              </span>
              <button ref={closeRef} type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="grid size-10 place-items-center rounded-lg text-muted hover:bg-subtle hover:text-ink">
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
