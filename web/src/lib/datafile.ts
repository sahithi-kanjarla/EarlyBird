import { useEffect, useState } from 'react'
import { FEED_URL } from './config'

export type DataState<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T; sample: boolean }

async function load<T>(url: string): Promise<T | null> {
  const r = await fetch(url, { cache: 'no-cache' })
  if (r.status === 404) return null
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  try {
    return (await r.json()) as T
  } catch {
    return null // an HTML fallback page: not generated yet
  }
}

/** A pipeline file next to jobs.json (e.g. "news.json"), or the bundled fictional sample
 *  when the pipeline has not made it yet. */
export function useDataFile<T>(name: string, sampleUrl: string): DataState<T> {
  const [state, setState] = useState<DataState<T>>({ status: 'loading' })
  useEffect(() => {
    let live = true
    ;(async () => {
      const real = await load<T>(new URL(name, new URL(FEED_URL, window.location.href)).href)
      const data = real ?? (await load<T>(sampleUrl))
      if (!data) throw new Error(`no ${name}`)
      if (live) setState({ status: 'ready', data, sample: !real })
    })().catch((e: Error) => live && setState({ status: 'error', message: e.message }))
    return () => {
      live = false
    }
  }, [name, sampleUrl])
  return state
}
