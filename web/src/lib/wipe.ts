// "Delete everything from this browser", and telling other open JobScoop tabs about it: a tab
// keeps its data in memory and would write it back.
const channel = () => ('BroadcastChannel' in globalThis ? new BroadcastChannel('jobscoop') : null)

export function tellOtherTabs(what: 'wiped' | 'signed-out') {
  const c = channel()
  c?.postMessage(what)
  c?.close()
}

/** Reload when another tab deleted the data or signed out. */
export function listenToOtherTabs(): () => void {
  const c = channel()
  if (c) c.onmessage = (e) => (e.data === 'wiped' || e.data === 'signed-out') && window.location.reload()
  return () => c?.close()
}

const ours = (key: string) => /^(jobscoop|earlybird)[.:-]/.test(key)

/** Everything JobScoop keeps in this browser. Other pages on the same address are left alone. */
export async function wipeBrowser(): Promise<void> {
  for (const store of [localStorage, sessionStorage]) for (const key of Object.keys(store)) if (ours(key)) store.removeItem(key)
  const names = new Set(['jobscoop', 'jobscoop-sync'])
  for (const d of (await indexedDB.databases?.().catch(() => [])) ?? []) if (d.name && /^jobscoop/.test(d.name)) names.add(d.name)
  for (const name of names) {
    await new Promise<void>((ok) => {
      const r = indexedDB.deleteDatabase(name)
      r.onsuccess = r.onerror = r.onblocked = () => ok()
    })
  }
  tellOtherTabs('wiped')
}
