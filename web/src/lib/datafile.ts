import { useEffect, useState } from 'react'
import { FEED_URL } from './config'
import { keepFresh } from './refresh'

export type DataState<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T; sample: boolean }

/** One JSON file, or null when it does not exist. */
export async function load<T>(url: string): Promise<T | null> {
  const r = await fetch(url, { cache: 'no-cache' })
  if (r.status === 404) return null
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  try {
    return (await r.json()) as T
  } catch {
    return null // an HTML fallback page: not generated yet
  }
}

export const dataUrl = (name: string) => new URL(name, new URL(FEED_URL, window.location.href)).href

/** A pipeline file next to jobs.json (e.g. "news.json"). When the pipeline has not made it
 *  yet: the bundled fictional sample, or `empty` for files that have no sample. `empty`
 *  must be a constant, so the effect does not run again on every render. */
export function useDataFile<T>(name: string, sampleUrl: string | null, empty?: T): DataState<T> {
  const [state, setState] = useState<DataState<T>>({ status: 'loading' })
  useEffect(() => {
    let live = true
    ;(async () => {
      const real = await load<T>(dataUrl(name))
      const data = real ?? (sampleUrl ? await load<T>(sampleUrl) : empty)
      if (!data) throw new Error(`no ${name}`)
      if (live) setState({ status: 'ready', data, sample: !real && !!sampleUrl })
    })().catch((e: Error) => live && setState({ status: 'error', message: e.message }))
    const stop = keepFresh(() => {
      load<T>(dataUrl(name))
        .then((data) => data && live && setState({ status: 'ready', data, sample: false }))
        .catch(() => {})
    })
    return () => {
      live = false
      stop()
    }
  }, [name, sampleUrl, empty])
  return state
}
