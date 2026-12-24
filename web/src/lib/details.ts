import { useEffect, useState } from 'react'
import { FEED_URL } from './config'
import type { Job, JobDetails } from '../types'
import { loadSampleShard } from './sample'

const cache = new Map<number, Promise<Record<string, JobDetails>>>()
let source: 'real' | 'sample' = 'real'

/** Details come from data/details/ normally, or from the bundled sample shards. */
export function setDetailsSource(s: 'real' | 'sample') {
  source = s
  cache.clear()
}

async function fetchShard(shard: number): Promise<Record<string, JobDetails>> {
  if (source === 'sample') return loadSampleShard(shard)
  const url = new URL(`details/${String(shard).padStart(2, '0')}.json`, new URL(FEED_URL, window.location.href))
  const r = await fetch(url)
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json() as Promise<Record<string, JobDetails>>
}

function loadShard(shard: number): Promise<Record<string, JobDetails>> {
  let hit = cache.get(shard)
  if (!hit) {
    hit = fetchShard(shard)
    hit.catch(() => cache.delete(shard)) // let a later open retry
    cache.set(shard, hit)
  }
  return hit
}

/** The saved description of one job, or '' (for example Zoho Recruit, which browsers can't ask). */
export const savedDescription = (job: Job): Promise<string> => loadShard(job.shard).then((all) => all[job.id]?.description ?? '').catch(() => '')

export type DetailsState = { status: 'idle' | 'loading' | 'error' } | { status: 'ready'; details: JobDetails }

/** Load a job's description and trust notes once it is opened. */
export function useJobDetails(job: Job | null): DetailsState {
  const [result, setResult] = useState<{ id: string; details?: JobDetails } | null>(null)
  const have = job !== null && result?.id === job.id
  useEffect(() => {
    if (!job || (have && result?.details)) return
    let live = true
    loadShard(job.shard)
      .then((all) => live && setResult({ id: job.id, details: all[job.id] ?? {} }))
      .catch(() => live && setResult({ id: job.id }))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id, job?.shard])
  if (!job) return { status: 'idle' }
  if (have && result?.details) return { status: 'ready', details: result.details }
  if (have) return { status: 'error' }
  return { status: 'loading' }
}
