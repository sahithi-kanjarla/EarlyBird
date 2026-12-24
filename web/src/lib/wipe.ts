// "Delete everything from this browser", and telling other open JobScoop tabs about it: a tab
// keeps its data in memory, and a key or pass of its own, and would write it back.
const channel = () => ('BroadcastChannel' in globalThis ? new BroadcastChannel('jobscoop') : null)
/** A page also hears its own messages, so each says who it is from. */
const ME = crypto.randomUUID()
const ours = (key: string) => /^(jobscoop|earlybird)[.:-]/.test(key)
const clear = (store: Storage) => Object.keys(store).filter(ours).forEach((key) => store.removeItem(key))

/** When another tab deleted the data: forget this tab's part too, and start again. */
export function listenToOtherTabs(): () => void {
  const c = channel()
  if (c) {
    c.onmessage = (e) => {
      if (e.data?.wipedBy === undefined || e.data.wipedBy === ME) return
      clear(sessionStorage)
      window.location.reload()
    }
  }
  return () => c?.close()
}

/** One sync or deletion at a time, in all tabs together. */
export async function alone<T>(work: () => Promise<T>): Promise<T> {
  return navigator.locks ? ((await navigator.locks.request('jobscoop-sync', work)) as T) : work()
}

/** Everything JobScoop keeps in this browser. Other pages on the same address are left alone. */
export async function wipeBrowser(): Promise<void> {
  localStorage.removeItem('jobscoop:sync') // first: a sync that is running sees this and stops
  await alone(async () => {
    for (const store of [localStorage, sessionStorage]) clear(store)
    const names = new Set(['jobscoop', 'jobscoop-sync'])
    for (const d of (await indexedDB.databases?.().catch(() => [])) ?? []) if (d.name && /^jobscoop/.test(d.name)) names.add(d.name)
    for (const name of names) {
      await new Promise<void>((ok) => {
        const r = indexedDB.deleteDatabase(name)
        r.onsuccess = r.onerror = r.onblocked = () => ok()
      })
    }
  })
  const c = channel()
  c?.postMessage({ wipedBy: ME })
  c?.close()
}
