import { useEffect, useState } from 'react'
import { setDetailsSource } from './lib/details'
import { loadSampleFeed } from './lib/sample'
import type { Feed } from './types'
import { FEED_URL } from './lib/config'
import { keepFresh } from './lib/refresh'


export type FeedState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; feed: Feed; sample: boolean }

class Missing extends Error {}

/** The real feed, or null when it has not been generated yet (404, or an HTML fallback page). */
async function loadRealFeed(): Promise<Feed> {
  const r = await fetch(FEED_URL, { cache: 'no-cache' })
  if (r.status === 404) throw new Missing()
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  try {
    return (await r.json()) as Feed
  } catch {
    throw new Missing()
  }
}

export function useFeed(): FeedState {
  const [state, setState] = useState<FeedState>({ status: 'loading' })
  // Pick up the next hourly run without a reload. An unchanged feed changes nothing.
  useEffect(
    () =>
      keepFresh(() => {
        loadRealFeed()
          .then((feed) =>
            setState((old) => (old.status === 'ready' && (old.sample || old.feed.generated_at === feed.generated_at) ? old : { status: 'ready', feed, sample: false })),
          )
          .catch(() => {})
      }),
    [],
  )
  useEffect(() => {
    loadRealFeed()
      .then((feed) => setState({ status: 'ready', feed, sample: false }))
      .catch(async (e: Error) => {
        if (!(e instanceof Missing)) return setState({ status: 'error', message: e.message })
        try {
          const feed = await loadSampleFeed(new Date())
          setDetailsSource('sample')
          setState({ status: 'ready', feed, sample: true })
        } catch (err) {
          setState({ status: 'error', message: (err as Error).message })
        }
      })
  }, [])
  return state
}
