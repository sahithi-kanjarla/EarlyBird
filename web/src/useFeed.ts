import { useEffect, useState } from 'react'
import type { Feed } from './types'

export const FEED_URL = import.meta.env.VITE_JOBS_URL ?? './data/jobs.json'

export type FeedState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; feed: Feed }

export function useFeed(): FeedState {
  const [state, setState] = useState<FeedState>({ status: 'loading' })
  useEffect(() => {
    fetch(FEED_URL, { cache: 'no-cache' })
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 404 ? 'missing' : `HTTP ${r.status}`)
        setState({ status: 'ready', feed: (await r.json()) as Feed })
      })
      .catch((e: Error) => setState({ status: 'error', message: e.message }))
  }, [])
  return state
}
