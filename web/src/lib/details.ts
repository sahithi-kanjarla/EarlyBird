import { useEffect, useState } from 'react'
import { FEED_URL } from '../useFeed'
import type { Job, JobDetails } from '../types'

const cache = new Map<number, Promise<Record<string, JobDetails>>>()

function loadShard(shard: number): Promise<Record<string, JobDetails>> {
  let hit = cache.get(shard)
  if (!hit) {
    const url = new URL(`details/${String(shard).padStart(2, '0')}.json`, new URL(FEED_URL, window.location.href))
    hit = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.json() as Promise<Record<string, JobDetails>>
    })
    hit.catch(() => cache.delete(shard)) // let a later open retry
    cache.set(shard, hit)
  }
  return hit
}

export type DetailsState = { status: 'idle' | 'loading' | 'error' } | { status: 'ready'; details: JobDetails }

/** Load a job's description and trust notes once its row is opened. */
export function useJobDetails(job: Job, open: boolean): DetailsState {
  const [result, setResult] = useState<{ id: string; details?: JobDetails } | null>(null)
  const have = result?.id === job.id
  useEffect(() => {
    if (!open || (have && result?.details)) return
    let live = true
    loadShard(job.shard)
      .then((all) => live && setResult({ id: job.id, details: all[job.id] ?? {} }))
      .catch(() => live && setResult({ id: job.id }))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, job.id, job.shard])
  if (have && result?.details) return { status: 'ready', details: result.details }
  if (have) return { status: 'error' }
  return { status: open ? 'loading' : 'idle' }
}
