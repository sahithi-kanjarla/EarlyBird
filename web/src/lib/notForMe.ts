// "Not for me", with a reason. The list itself is kept, not just its effect, so taking a job
// off the list takes its effect on the ranking away too. Only in this browser.
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { CompanyInfo, Job } from '../types'
import { salaryInr, titleKeys } from './match'
import { namesPlace } from './places'
import { norm, RULES } from './rules'

export type Reason = 'role' | 'company' | 'place' | 'senior' | 'pay'

export const REASON_LABEL: Record<Reason, string> = {
  role: 'Wrong role',
  company: 'Not this company',
  place: 'Wrong place',
  senior: 'Too senior',
  pay: 'Pay too low',
}

/** What we need to remember about the job, since it leaves the feed one day. */
export interface NotForMeItem {
  id: string
  title: string
  company_id: string
  company: string
  reason: Reason | null // null: hidden without saying why
  at: string
  roles: string[]
  domains: string[]
  places: string[]
  exp?: number
  levelTwo?: boolean
  pay?: number // INR a year
}

const LEVEL_TWO = /\bii\b|\b(engineer|developer|sdet|sde|sre)\s*-?\s*2\b|\b2\s*$/i

export function describe(job: Job, company: CompanyInfo | undefined, reason: Reason | null, now: Date): NotForMeItem {
  return {
    id: job.id,
    title: job.title,
    company_id: job.company_id,
    company: company?.name ?? job.company_id,
    reason,
    at: now.toISOString(),
    roles: titleKeys(job.title),
    domains: job.domains ?? [],
    places: job.locations.slice(0, 3),
    exp: job.exp_min,
    levelTwo: LEVEL_TWO.test(job.title) || undefined,
    pay: salaryInr(job) ?? undefined,
  }
}

const city = (location: string) => location.split(',')[0].trim()

export interface Effect {
  points: number // zero or less, added to the score
  block: string | null // out altogether: the user said no to the company
  why: string[]
}

const NONE: Effect = { points: 0, block: null, why: [] }
const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

/** What the user's reasons say about another job. One "no" is a hint, three are a habit, so
 *  the effect grows with the count and then stops. A company is the exception: no means no. */
export function effectOn(job: Job, items: NotForMeItem[]): Effect {
  if (!items.length) return NONE
  let points = 0
  const why: string[] = []
  const lower = (n: number, each: number, most: number, text: string) => {
    if (!n) return
    points -= Math.min(most, n * each)
    why.push(text)
  }
  if (items.some((i) => i.reason === 'company' && i.company_id === job.company_id)) return { points: 0, block: 'you said no to this company', why: [] }

  const roles = titleKeys(job.title)
  const title = norm(job.title)
  const role = items.filter((i) => i.reason === 'role')
  const same = role.filter((i) => norm(i.title) === title).length
  // The narrowest role the two share: "software" alone says too little to count.
  const alike = role.filter((i) => norm(i.title) !== title && i.roles.some((r) => r !== 'software' && roles.includes(r)))
  lower(same, 20, 20, 'you passed on this exact role')
  if (alike.length) {
    const key = alike[0].roles.find((r) => r !== 'software' && roles.includes(r))
    lower(alike.length, 5, 15, `you passed on ${plural(alike.length, `${RULES.roles.find((r) => r.key === key)?.label ?? key} role`)}`)
  }

  const place = items.filter((i) => i.reason === 'place')
  if (place.length && job.remote !== 'remote' && job.locations.length) {
    const no = [...new Set(place.flatMap((i) => i.places.map(city)))]
    const hit = job.locations.every((l) => no.some((p) => namesPlace(l, p)))
    lower(hit ? place.filter((i) => i.places.some((p) => job.locations.some((l) => namesPlace(l, city(p))))).length : 0, 8, 16, `you passed on jobs in ${city(job.locations[0])}`)
  }

  const senior = items.filter((i) => i.reason === 'senior')
  const asks = job.exp_min
  const tooSenior = senior.filter((i) => (i.exp !== undefined && i.exp > 0 && asks !== undefined && asks >= i.exp) || (i.levelTwo && LEVEL_TWO.test(job.title))).length
  lower(tooSenior, 8, 16, asks ? `you find ${asks}+ years too senior` : 'you find level II too senior')

  const pay = salaryInr(job)
  const low = items.filter((i) => i.reason === 'pay' && i.pay !== undefined && pay !== null && pay <= i.pay).length
  lower(low, 15, 15, 'pays no more than a job you turned down for pay')

  const quiet = items.filter((i) => i.reason === null && i.company_id === job.company_id).length
  lower(quiet, 3, 6, 'you hid other jobs here')
  return { points: Math.max(-30, points), block: null, why }
}

/** Jobs the user does not want to see again, and how to say so. */
export interface HiddenJobs {
  items: Set<string>
  hide: (id: string, reason: Reason | null) => void
  store: NotForMeStore
}

// ---------- storage ----------

const KEY = 'jobscoop:not-for-me'

export interface NotForMeStore {
  items: NotForMeItem[]
  ids: Set<string>
  add: (item: NotForMeItem) => void
  remove: (id: string) => void
  clear: () => void
}

function read(): NotForMeItem[] {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(d) ? d.filter((i) => i && typeof i.id === 'string' && Array.isArray(i.roles) && Array.isArray(i.places)) : []
  } catch {
    return []
  }
}

export function useNotForMe(): NotForMeStore {
  const [items, setItems] = useState<NotForMeItem[]>(read)
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(items)), [items])
  const add = useCallback((item: NotForMeItem) => setItems((all) => [item, ...all.filter((i) => i.id !== item.id)].slice(0, 1000)), [])
  const remove = useCallback((id: string) => setItems((all) => all.filter((i) => i.id !== id)), [])
  const clear = useCallback(() => setItems([]), [])
  return useMemo(() => ({ items, ids: new Set(items.map((i) => i.id)), add, remove, clear }), [items, add, remove, clear])
}
