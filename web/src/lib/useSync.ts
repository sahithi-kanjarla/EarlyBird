// Google Drive sync for the app: when it runs, and what the screens show about it.
//
// Several tabs share localStorage and one memory of the last sync, but each has its own copy in
// React and its own Google pass. So a sync always reads what is stored, never this tab's copy; every tab
// takes over what another one stored; and a pass is used only for the account that is signed in.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { loadBank, loadTemplate, saveBank, saveTemplate, clearBank, type Bank } from './byok'
import { googleClientId } from './config'
import { openDrive, SignedOut } from './drive'
import { askGoogle, dropPass, pass, passFor, revoke, setPassAccount } from './google'
import { loadStoredProfile, normalizeProfile, type ProfileStore } from './profile'
import { loadContact, saveContact } from './resumeHeader'
import type { StoredSet } from './store'
import { emptyDrive, Emptied, forgetMemory, readMemory, Stopped, syncOnce, writeMemory, type Here } from './sync'
import { combine, stable, type Conflict, type Json } from './syncDoc'
import { importTracker, readTracker, type TrackerData, type TrackerStore } from './tracker'
import { allSaved } from './vault'
import { alone, wipeBrowser } from './wipe'

const MARK = 'jobscoop:sync'
const LAST = 'jobscoop:sync-last'
const CONFLICTS = 'jobscoop:sync-conflicts'
const SOON = 4000
const OFTEN = 5 * 60_000

interface Mark {
  account: string
  dev: string
  at?: string
}
/** paused: Google's pass ran out, one click brings it back. emptied: the Drive copy was deleted. */
export type SyncState = 'off' | 'idle' | 'busy' | 'paused' | 'error' | 'emptied'
export interface Sync {
  /** False when this site has no Google client ID: then nothing about Google is shown. */
  offered: boolean
  state: SyncState
  error: string
  at: string | null
  conflicts: Conflict[]
  /** 'choose': the data here may not belong in that account, so the person must say what to do. */
  signIn: () => Promise<'done' | 'choose'>
  choose: (how: 'join' | 'drive' | 'cancel') => Promise<void>
  resume: () => Promise<void>
  syncNow: () => void
  signOut: () => Promise<void>
  deleteCopy: () => Promise<void>
  dismissConflicts: () => void
}

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}
const storedSaved = () => new Set(read<string[]>('jobscoop:saved') ?? [])
/** For questions right after signing in; a sync uses the pass of its own account only. */
const anyDrive = openDrive(pass)

interface Stores {
  profile: ProfileStore
  saved: StoredSet
  tracker: TrackerStore
}

/** Put these values into the app's own state, which then stores them. `was`: what this tab had, so
 *  that a change made here in the same moment is kept. */
function adopt(s: Stores, next: { profile?: Json | null; saved: Set<string>; tracker: TrackerData }) {
  if (next.profile !== undefined && stable(next.profile) !== stable(s.profile.profile)) {
    if (next.profile) s.profile.save(normalizeProfile(next.profile).profile)
    else s.profile.clear()
  }
  for (const id of new Set([...next.saved, ...s.saved.items])) if (next.saved.has(id) !== s.saved.items.has(id)) s.saved.toggle(id)
  const was = s.tracker.data
  if (stable({ ...was, ...next.tracker }) !== stable(was)) {
    s.tracker.update((cur) => (cur === was ? { ...cur, ...next.tracker } : (combine(was as unknown as Json, { ...was, ...next.tracker } as unknown as Json, cur as unknown as Json, '', []) as unknown as TrackerData)))
  }
}

export function useSync({ profile, saved, tracker, ready }: Stores & { ready: boolean }): Sync {
  const offered = useMemo(() => !!googleClientId(), [])
  const [mark, setMark] = useState<Mark | null>(() => (offered ? read<Mark>(MARK) : null))
  const [state, setState] = useState<SyncState>(() => (mark ? (passFor(mark.account) ? 'idle' : 'paused') : 'off'))
  const [error, setError] = useState('')
  const [conflicts, setConflicts] = useState<Conflict[]>(() => read<Conflict[]>(CONFLICTS) ?? [])
  const stores = useRef<Stores>({ profile, saved, tracker })
  useEffect(() => {
    stores.current = { profile, saved, tracker }
  })
  const asked = useRef('') // the account being signed in to

  const keepMark = useCallback((m: Mark | null) => {
    if (m) localStorage.setItem(MARK, JSON.stringify(m))
    else localStorage.removeItem(MARK)
    setMark(m)
  }, [])
  const keepConflicts = useCallback((c: Conflict[]) => {
    if (c.length) localStorage.setItem(CONFLICTS, JSON.stringify(c))
    else localStorage.removeItem(CONFLICTS)
    setConflicts(c)
  }, [])

  const here = useMemo<Here>(
    () => ({
      read: () => ({ profile: loadStoredProfile(), bank: loadBank(), template: loadTemplate(), contact: loadContact(), saved: [...storedSaved()], tracker: readTracker() }),
      write: (d, found) => {
        const { applications: _, ...data } = importTracker(d.trackerFile) // throws before anything is changed
        if (found.length) keepConflicts([...found, ...(read<Conflict[]>(CONFLICTS) ?? [])].slice(0, 50))
        const files = [loadBank(), loadTemplate()]
        if (stable(d.bank) !== stable(files[0])) {
          if (d.bank) saveBank(d.bank as unknown as Bank)
          else clearBank()
        }
        if (d.template !== files[1]) saveTemplate(d.template)
        if (stable(files) !== stable([loadBank(), loadTemplate()])) window.dispatchEvent(new Event('jobscoop:tailor-files'))
        const c = (d.contact ?? {}) as { email?: string; phone?: string }
        const contact = { email: String(c.email ?? ''), phone: String(c.phone ?? '') }
        if (stable(contact) !== stable(loadContact())) saveContact(contact)
        // At once, so that it is stored before we remember that this browser has it.
        flushSync(() => adopt(stores.current, { profile: d.profile, saved: new Set(d.saved), tracker: data }))
      },
    }),
    [keepConflicts],
  )

  const failed = useCallback((e: unknown) => {
    if (e instanceof Stopped) return
    if (e instanceof SignedOut) {
      dropPass()
      setState('paused')
    } else {
      setState(e instanceof Emptied ? 'emptied' : 'error')
    }
    setError((e as Error).message)
  }, [])

  const busy = useRef<Promise<void> | null>(null)
  const again = useRef(false)
  const run = useCallback((): Promise<void> => {
    again.current = !!busy.current
    busy.current ??= (async () => {
      try {
        do {
          again.current = false
          await alone(async () => {
            const m = read<Mark>(MARK)
            if (!m) return setState('off')
            if (!passFor(m.account)) return setState('paused')
            setState('busy')
            const still = () => {
              const cur = read<Mark>(MARK)
              return cur?.account === m.account && cur.dev === m.dev
            }
            const done = await syncOnce(openDrive(() => passFor(m.account)), here, await readMemory(m.account), m.dev, Date.now, still)
            if (!still()) return
            await writeMemory(m.account, done.memory)
            keepMark({ ...m, at: new Date().toISOString() })
            setState('idle')
            setError('')
          })
        } while (again.current)
      } catch (e) {
        failed(e)
      } finally {
        busy.current = null
      }
    })()
    return busy.current
  }, [here, failed, keepMark])

  // Take over what another tab stored, whether or not anyone is signed in. Otherwise this tab
  // would write its old copy back with its next change, and a sync would see that as deletions.
  useEffect(() => {
    let timer = 0
    const refresh = () => {
      adopt(stores.current, { profile: loadStoredProfile() as unknown as Json | null, saved: storedSaved(), tracker: readTracker() })
      if (!offered) return
      const m = read<Mark>(MARK)
      setMark((old) => (stable(old) === stable(m) ? old : m))
      setConflicts(read<Conflict[]>(CONFLICTS) ?? [])
      if (m && pass() && !passFor(m.account)) dropPass()
      setState((s) => (!m ? 'off' : s === 'off' ? (passFor(m.account) ? 'idle' : 'paused') : s))
    }
    // The other tab writes the tracker last, so then all is there. Before that, wait for it: a
    // saved list without its tracker would be taken for a job that was just saved or unsaved.
    const onStorage = (e: StorageEvent) => {
      if (e.key && !['jobscoop:tracker', 'jobscoop:saved', 'jobscoop:profile', MARK, CONFLICTS].includes(e.key)) {
        if (e.key === 'jobscoop.bank' || e.key === 'jobscoop.template') window.dispatchEvent(new Event('jobscoop:tailor-files'))
        return
      }
      clearTimeout(timer)
      if (e.key === 'jobscoop:tracker') refresh()
      else timer = window.setTimeout(refresh, 200)
    }
    const back = () => document.visibilityState === 'visible' && refresh()
    window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', back)
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', back)
      window.removeEventListener('focus', back)
      document.removeEventListener('visibilitychange', back)
    }
  }, [offered])

  // Sync a little after every change, now and then, and when the person comes back.
  const on = !!mark && ready && state !== 'emptied'
  const { profile: p } = profile
  const { items } = saved
  const { data } = tracker
  useEffect(() => {
    if (!on) return
    const soon = setTimeout(() => void run(), SOON)
    return () => clearTimeout(soon)
  }, [on, run, p, items, data])
  useEffect(() => {
    if (!on) return
    const go = () => void (document.visibilityState === 'visible' && run())
    const every = setInterval(go, OFTEN)
    window.addEventListener('focus', go)
    window.addEventListener('jobscoop:tailor-files', go)
    return () => {
      clearInterval(every)
      window.removeEventListener('focus', go)
      window.removeEventListener('jobscoop:tailor-files', go)
    }
  }, [on, run])

  const newMark = (who: string): Mark => ({ account: who, dev: crypto.randomUUID().slice(0, 8) })
  const begin = async (who: string) => {
    await alone(forgetMemory)
    localStorage.removeItem(LAST)
    keepMark(newMark(who))
    setError('')
    await run()
  }
  const hasData = async () => {
    const h = here.read()
    return !!(h.profile || h.bank || h.saved.length || Object.keys(h.tracker.items).length || (await allSaved()).length)
  }

  return {
    offered,
    state,
    error,
    at: mark?.at ?? null,
    conflicts,
    signIn: async () => {
      await askGoogle('select_account')
      const who = await anyDrive.who()
      setPassAccount(who)
      asked.current = who
      const there = (await anyDrive.list()).some((f) => f.name.startsWith('state-'))
      const before = localStorage.getItem(LAST)
      if ((there || (before && before !== who)) && (await hasData())) return 'choose'
      await begin(who)
      return 'done'
    },
    choose: async (how) => {
      if (how === 'cancel') return dropPass()
      if (how === 'join') return begin(asked.current)
      // Nothing of what was here may reach the account: delete all of it and start again.
      const kept = sessionStorage.getItem('jobscoop:google-pass')
      await wipeBrowser()
      if (kept) sessionStorage.setItem('jobscoop:google-pass', kept)
      localStorage.setItem(MARK, JSON.stringify(newMark(asked.current)))
      window.location.reload()
      await new Promise(() => undefined) // the page is going away
    },
    resume: async () => {
      const m = read<Mark>(MARK)
      await askGoogle('')
      const who = await anyDrive.who()
      if (m && who !== m.account) {
        dropPass()
        throw new Error('That is a different Google account. Choose the one you used before, or sign out first.')
      }
      setPassAccount(who)
      if (state === 'emptied') await alone(forgetMemory) // put the copy back, now that the person asked
      setState('idle')
      await run()
    },
    syncNow: () => void run(),
    signOut: async () => {
      if (mark && passFor(mark.account) && state !== 'emptied') await run()
      if (mark) localStorage.setItem(LAST, mark.account)
      keepMark(null)
      keepConflicts([])
      setState('off')
      dropPass()
      await alone(forgetMemory)
    },
    deleteCopy: async () => {
      if (!mark) return
      if (!passFor(mark.account)) {
        await askGoogle('')
        const who = await anyDrive.who()
        if (who !== mark.account) {
          dropPass()
          throw new Error('That is a different Google account. Nothing was deleted.')
        }
        setPassAccount(who)
      }
      const token = passFor(mark.account)
      keepMark(null) // a sync that is running, here or in another tab, sees this and stops
      try {
        await alone(() => emptyDrive(openDrive(() => token)))
      } catch (e) {
        keepMark(mark)
        throw e
      }
      setState('off')
      keepConflicts([])
      await alone(forgetMemory)
      await revoke()
    },
    dismissConflicts: () => keepConflicts([]),
  }
}
