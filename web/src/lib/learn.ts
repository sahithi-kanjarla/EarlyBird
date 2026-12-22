// Learning from save and hide (PRD 6.6 step 4): each action nudges the features of that job.
import { useCallback, useState } from 'react'
import type { CompanyInfo, Job } from '../types'
import { titleKeys } from './match'

export type Weights = Record<string, number>
const KEY = 'jobscoop:learned'
const CAP = 5 // one feature never counts more than this many actions

/** What a job is made of, for learning: its company, role family and domains. */
export function features(job: Job, company?: CompanyInfo): string[] {
  const domains = new Set([...(job.domains ?? []), ...(company?.domains ?? [])])
  return [`c:${job.company_id}`, ...titleKeys(job.title).map((k) => `r:${k}`), ...[...domains].map((d) => `d:${d}`)]
}

export function learnFrom(w: Weights, feats: string[], delta: 1 | -1): Weights {
  const next = { ...w }
  for (const f of feats) next[f] = Math.max(-CAP, Math.min(CAP, (next[f] ?? 0) + delta))
  return next
}

/** -8..8 points: the company counts double, roles and domains once each. */
export function nudge(w: Weights, feats: string[]): number {
  let sum = 0
  for (const f of feats) sum += (w[f] ?? 0) * (f.startsWith('c:') ? 2 : 1)
  return Math.max(-8, Math.min(8, sum))
}

export interface Learned {
  weights: Weights
  record: (job: Job, company: CompanyInfo | undefined, delta: 1 | -1) => void
  reset: () => void
}

export function useLearned(): Learned {
  const [weights, setWeights] = useState<Weights>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Weights
    } catch {
      return {}
    }
  })
  const record = useCallback((job: Job, company: CompanyInfo | undefined, delta: 1 | -1) => {
    setWeights((w) => {
      const next = learnFrom(w, features(job, company), delta)
      localStorage.setItem(KEY, JSON.stringify(next))
      return next
    })
  }, [])
  const reset = useCallback(() => {
    localStorage.removeItem(KEY)
    setWeights({})
  }, [])
  return { weights, record, reset }
}
