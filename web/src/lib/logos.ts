// Company logos collected by the pipeline (pipeline/logos.py) and served with the site. The
// browser never asks a logo service or the company's own site.
import { useEffect, useState } from 'react'
import { FEED_URL } from './config'

/** domain -> [company name, file type] */
export type LogoIndex = { byDomain: Record<string, [string, string]>; byName: Map<string, string> }

const EMPTY: LogoIndex = { byDomain: {}, byName: new Map() }
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

export function buildIndex(byDomain: LogoIndex['byDomain']): LogoIndex {
  const byName = new Map<string, string>()
  const clash = new Set<string>()
  for (const [domain, [name]] of Object.entries(byDomain)) {
    const key = plain(name)
    if (byName.has(key)) clash.add(key)
    byName.set(key, domain)
  }
  for (const key of clash) byName.delete(key) // two companies with one name: show neither
  return { byDomain, byName }
}

const base = () => new URL('logos/', new URL(FEED_URL, window.location.href)).href

/** The logo's address, by domain, or by exact name when no domain is known. */
export function logoFor(index: LogoIndex, id: string | undefined, name: string, root = base()): string | null {
  const domain = id && index.byDomain[id] ? id : id?.includes('.') ? undefined : index.byName.get(plain(name))
  return domain ? `${root}${domain}.${index.byDomain[domain][1]}` : null
}

let promise: Promise<LogoIndex> | null = null
let ready: LogoIndex | null = null

function load(): Promise<LogoIndex> {
  promise ??= fetch(`${base()}index.json`)
    .then((r) => (r.ok ? r.json() : {}))
    .then((d: LogoIndex['byDomain']) => (ready = buildIndex(d)))
    .catch(() => (ready = EMPTY))
  return promise
}

/** The index, loaded once for the whole app. */
export function useLogoIndex(): LogoIndex {
  const [index, setIndex] = useState(ready ?? EMPTY)
  useEffect(() => {
    let live = true
    void load().then((i) => live && setIndex(i))
    return () => {
      live = false
    }
  }, [])
  return index
}
