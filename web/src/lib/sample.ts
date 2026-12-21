import type { Feed, JobDetails } from '../types'

const HOUR_FIELDS = ['posted_at', 'first_seen_at', 'last_seen_at'] as const

function shift(iso: string | undefined, ms: number): string | undefined {
  return iso ? new Date(new Date(iso).getTime() + ms).toISOString() : iso
}

/** Move a sample feed's dates so it looks freshly fetched, keeping every job's age. */
export function rebaseFeed(feed: Feed, now: Date, ageMinutes = 12): Feed {
  const ms = now.getTime() - ageMinutes * 60_000 - new Date(feed.generated_at).getTime()
  return {
    ...feed,
    generated_at: shift(feed.generated_at, ms)!,
    jobs: feed.jobs.map((j) => {
      const out = { ...j }
      for (const f of HOUR_FIELDS) if (out[f]) out[f] = shift(out[f], ms)!
      return out
    }),
  }
}

// Bundled with the app; only fetched when the real feed is missing.
const SAMPLE_FEED_URL = new URL('../../sample-data/jobs.json', import.meta.url).href
const SAMPLE_SHARDS = import.meta.glob<Record<string, JobDetails>>('../../sample-data/details/*.json', { import: 'default' })

export async function loadSampleFeed(now: Date): Promise<Feed> {
  const r = await fetch(SAMPLE_FEED_URL)
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return rebaseFeed((await r.json()) as Feed, now)
}

/** One sample details shard, loaded on demand. */
export async function loadSampleShard(shard: number): Promise<Record<string, JobDetails>> {
  const load = SAMPLE_SHARDS[`../../sample-data/details/${String(shard).padStart(2, '0')}.json`]
  if (!load) throw new Error('missing')
  return load()
}
