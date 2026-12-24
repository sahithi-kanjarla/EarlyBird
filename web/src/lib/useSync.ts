// Google Drive sync for the app: when it runs, and what the screens show about it.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadBank, loadTemplate, saveBank, saveTemplate, clearBank, type Bank } from './byok'
import { googleClientId } from './config'
import { openDrive, SignedOut } from './drive'
import { askGoogle, dropPass, pass, revoke } from './google'
import { loadStoredProfile, normalizeProfile, type ProfileStore } from './profile'
import { loadContact, saveContact } from './resumeHeader'
import type { StoredSet } from './store'
import { emptyDrive, Emptied, forgetMemory, readMemory, syncOnce, writeMemory, type Here } from './sync'
import { stable, type Conflict } from './syncDoc'
import { emptyTracker, importTracker, readTracker, type TrackerStore } from './tracker'
import { allSaved, dropSaved } from './vault'
import { tellOtherTabs } from './wipe'

const MARK = 'jobscoop:sync'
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
  /** 'choose': this browser and that Drive both have data, and the person must say what to do. */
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
const drive = openDrive(pass)

export function useSync({ profile, saved, tracker, ready }: { profile: ProfileStore; saved: StoredSet; tracker: TrackerStore; ready: boolean }): Sync {
  const offered = useMemo(() => !!googleClientId(), [])
  const [mark, setMark] = useState<Mark | null>(() => (offered ? read<Mark>(MARK) : null))
  const [state, setState] = useState<SyncState>(() => (mark ? (pass() ? 'idle' : 'paused') : 'off'))
  const [error, setError] = useState('')
  const [conflicts, setConflicts] = useState<Conflict[]>(() => read<Conflict[]>(CONFLICTS) ?? [])
  const stores = useRef({ profile, saved, tracker })
  useEffect(() => {
    stores.current = { profile, saved, tracker }
  })
  const account = useRef(mark?.account ?? '')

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

  /** The app's own state, through the app's own functions. */
  const here = useMemo<Here>(
    () => ({
      read: () => {
        const s = stores.current
        return { profile: s.profile.profile, bank: loadBank(), template: loadTemplate(), contact: loadContact(), saved: [...s.saved.items], tracker: s.tracker.data }
      },
      write: (d) => {
        const s = stores.current
        const t = importTracker(d.trackerFile) // throws before anything is changed
        if (stable(d.profile) !== stable(s.profile.profile)) {
          if (d.profile) s.profile.save(normalizeProfile(d.profile).profile)
          else s.profile.clear()
        }
        const files = [loadBank(), loadTemplate()]
        if (stable(d.bank) !== stable(files[0])) {
          if (d.bank) saveBank(d.bank as unknown as Bank)
          else clearBank()
        }
        if (d.template !== files[1]) saveTemplate(d.template)
        if (stable(files) !== stable([loadBank(), loadTemplate()])) window.dispatchEvent(new Event('jobscoop:tailor-files'))
        const c = d.contact as { email?: string; phone?: string } | null
        if (c && stable(c) !== stable(loadContact())) saveContact({ email: String(c.email ?? ''), phone: String(c.phone ?? '') })
        const want = new Set(d.saved)
        for (const id of new Set([...want, ...s.saved.items])) if (want.has(id) !== s.saved.items.has(id)) s.saved.toggle(id)
        const { applications: _, ...data } = t
        if (stable({ ...s.tracker.data, ...data }) !== stable(s.tracker.data)) s.tracker.update((cur) => ({ ...cur, ...data }))
      },
    }),
    [],
  )

  const failed = useCallback((e: unknown) => {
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
          const m = read<Mark>(MARK)
          if (!m) return
          if (!pass()) return setState('paused')
          setState('busy')
          const work = async () => {
            const done = await syncOnce(drive, here, await readMemory(m.account), m.dev)
            if (!read<Mark>(MARK)) return // signed out meanwhile
            await writeMemory(m.account, done.memory)
            if (done.conflicts.length) keepConflicts([...done.conflicts, ...(read<Conflict[]>(CONFLICTS) ?? [])].slice(0, 50))
            keepMark({ ...m, at: new Date().toISOString() })
          }
          // One tab at a time: they share one memory of the last sync.
          await (navigator.locks ? navigator.locks.request('jobscoop-sync', work) : work())
          setState('idle')
          setError('')
        } while (again.current)
      } catch (e) {
        failed(e)
      } finally {
        busy.current = null
      }
    })()
    return busy.current
  }, [here, failed, keepConflicts, keepMark])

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

  // Two tabs of JobScoop: take over what the other one changed, so this one does not undo it.
  useEffect(() => {
    if (!on) return
    const other = (e: StorageEvent) => {
      const s = stores.current
      if (e.key === 'jobscoop:tracker') s.tracker.update(readTracker)
      else if (e.key === 'jobscoop:profile') {
        const stored = loadStoredProfile()
        if (stored) s.profile.save(stored)
        else s.profile.clear()
      } else if (e.key === 'jobscoop:saved') {
        const want = new Set(JSON.parse(e.newValue ?? '[]') as string[])
        for (const id of new Set([...want, ...s.saved.items])) if (want.has(id) !== s.saved.items.has(id)) s.saved.toggle(id)
      } else if (e.key === MARK) {
        const m = read<Mark>(MARK)
        setMark(m)
        if (!m) setState('off')
      }
    }
    window.addEventListener('storage', other)
    return () => window.removeEventListener('storage', other)
  }, [on])

  const begin = async (who: string) => {
    await forgetMemory()
    keepMark({ account: who, dev: crypto.randomUUID().slice(0, 8) })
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
      const who = await drive.who()
      account.current = who
      const there = (await drive.list()).some((f) => f.name.startsWith('state-'))
      if (there && (await hasData())) return 'choose'
      await begin(who)
      return 'done'
    },
    choose: async (how) => {
      if (how === 'cancel') return dropPass()
      if (how === 'drive') {
        const s = stores.current
        s.profile.clear()
        s.saved.clear()
        s.tracker.update(emptyTracker)
        clearBank()
        saveTemplate(null)
        saveContact({ email: '', phone: '' })
        for (const a of await allSaved()) await dropSaved(a.id)
        await new Promise((ok) => setTimeout(ok, 50)) // let the app take the empty state
      }
      await begin(account.current)
    },
    resume: async () => {
      const m = read<Mark>(MARK)
      await askGoogle('')
      if (m && (await drive.who()) !== m.account) {
        dropPass()
        throw new Error('That is a different Google account. Choose the one you used before, or sign out first.')
      }
      if (state === 'emptied') await forgetMemory() // put the copy back, now that the person asked
      setState('idle')
      await run()
    },
    syncNow: () => void run(),
    signOut: async () => {
      if (pass() && state !== 'emptied') await run()
      keepMark(null)
      keepConflicts([])
      setState('off')
      dropPass()
      await forgetMemory()
    },
    deleteCopy: async () => {
      if (!pass()) await askGoogle('')
      if (mark && (await drive.who()) !== mark.account) {
        dropPass()
        throw new Error('That is a different Google account. Nothing was deleted.')
      }
      keepMark(null) // no sync may put it back
      await busy.current
      try {
        await emptyDrive(drive)
      } catch (e) {
        keepMark(mark)
        throw e
      }
      setState('off')
      keepConflicts([])
      await forgetMemory()
      await revoke()
      tellOtherTabs('signed-out')
    },
    dismissConflicts: () => keepConflicts([]),
  }
}
