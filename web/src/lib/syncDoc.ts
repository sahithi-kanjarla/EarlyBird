// What is kept in Drive, as a set of small parts ("item:<job id>", "profile", ...), and how two
// copies become one. Every part counts the changes each device made to it, so we can tell "this
// one is newer" from "both changed it". When both changed it, the two are combined; nothing
// here depends on the devices' clocks being right.
import type { Contact } from './resumeHeader'
import type { Bank } from './byok'
import type { Profile } from './profile'
import { DEFAULT_FOLLOW_UP_DAYS, exportTracker, type TrackerData } from './tracker'

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json }
export interface Part {
  /** Changes made by each device. */
  s: Record<string, number>
  /** When it last changed. Only decides between two real changes to the same line. */
  t: number
  v?: Json
  /** Deleted. */
  d?: 1
}
export type Doc = Map<string, Part>

/** The applications kept in vault.ts: here only which version, and which Drive file holds it. */
export interface AppRef {
  u: string // updatedAt
  s: string // state
  f: string // file id
}
export interface LocalData {
  profile: Profile | null
  bank: Bank | null
  template: string | null
  contact: Contact
  saved: string[]
  tracker: TrackerData
  apps: Map<string, AppRef>
}
export interface Conflict {
  what: string
  kept: string
  other: string
}

// ---- comparing ----

const sorted = (_: string, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)
/** The same text for the same content, whatever the order of the fields. */
export const stable = (v: unknown): string => JSON.stringify(v, sorted) ?? ''
const same = (a: unknown, b: unknown) => stable(a) === stable(b)
const empty = (v: unknown) => v === undefined || v === null || v === '' || (typeof v === 'object' && Object.keys(v as object).length === 0)
const plain = (v: unknown): v is Record<string, Json> => !!v && typeof v === 'object' && !Array.isArray(v)

/** `a` already includes every change in `b`. */
const covers = (a: Part['s'], b: Part['s']) => Object.entries(b).every(([dev, n]) => (a[dev] ?? 0) >= n)
const join = (a: Part['s'], b: Part['s']) => {
  const out = { ...a }
  for (const [dev, n] of Object.entries(b)) out[dev] = Math.max(out[dev] ?? 0, n)
  return out
}

// ---- this browser <-> parts ----

/** Left out while it is the default, so that a new browser does not argue about it. */
const DAYS = 'tracker:followUpDays'
const TRACKER_OWN = new Set(['jobscoop_tracker', 'items', 'inbox', 'seenMail', 'applications'])

/** The AI key, the Gmail link and Google's token are never part of this. */
export function toParts(d: LocalData): Map<string, Json> {
  const out = new Map<string, Json>()
  const put = (k: string, v: unknown) => !empty(v) && out.set(k, JSON.parse(JSON.stringify(v)) as Json)
  put('profile', d.profile)
  put('bank', d.bank)
  put('template', d.template)
  if (d.contact.email || d.contact.phone) put('contact', d.contact)
  for (const id of d.saved) out.set(`saved:${id}`, true)
  const t = JSON.parse(exportTracker(d.tracker)) as Record<string, Json>
  for (const [id, item] of Object.entries((t.items ?? {}) as Record<string, Json>)) put(`item:${id}`, item)
  for (const p of (t.inbox ?? []) as { event: { id: string } }[]) put(`inbox:${p.event.id}`, p)
  put('seenMail', t.seenMail)
  for (const [k, v] of Object.entries(t)) if (!TRACKER_OWN.has(k) && !(k === 'followUpDays' && v === DEFAULT_FOLLOW_UP_DAYS)) put(`tracker:${k}`, v)
  for (const [id, ref] of d.apps) put(`app:${id}`, ref)
  return out
}

const live = (doc: Doc, prefix: string): [string, Json][] =>
  [...doc].filter(([k, p]) => k.startsWith(prefix) && !p.d && p.v !== undefined).map(([k, p]) => [k.slice(prefix.length), p.v as Json])

/** The other way. The tracker comes back as the text of an exported file, so that tracker.ts reads
 *  and checks it like any other import. */
export function fromParts(doc: Doc): { profile: Json | null; bank: Json | null; template: string | null; contact: Json | null; saved: string[]; trackerFile: string; apps: Map<string, AppRef> } {
  const one = (k: string) => (doc.get(k)?.d ? null : (doc.get(k)?.v ?? null))
  const items = live(doc, 'item:')
  const tracker = {
    jobscoop_tracker: 1,
    followUpDays: DEFAULT_FOLLOW_UP_DAYS,
    ...Object.fromEntries(live(doc, 'tracker:')),
    items: Object.fromEntries(items),
    inbox: live(doc, 'inbox:').map(([, v]) => v),
    seenMail: one('seenMail') ?? [],
    applications: [],
  }
  // A job in the Saved column must be in the saved list too, or the app takes it off again.
  const inSaved = items.filter(([, v]) => plain(v) && v.stage === 'saved').map(([id]) => id)
  return {
    profile: one('profile'),
    bank: one('bank'),
    template: typeof one('template') === 'string' ? (one('template') as string) : null,
    contact: one('contact'),
    saved: [...new Set([...live(doc, 'saved:').map(([id]) => id), ...inSaved])],
    trackerFile: JSON.stringify(tracker),
    apps: new Map(live(doc, 'app:') as unknown as [string, AppRef][]),
  }
}

/** Compare this browser with what it last had in common with Drive, and mark what changed here.
 *  `keep`: parts that are missing here for another reason than the user deleting them. */
export function stamp(base: Doc | null, now: Map<string, Json>, dev: string, at: number, keep: (key: string) => boolean = () => false): Doc {
  const out: Doc = new Map()
  const next = (b?: Part) => ({ s: { ...b?.s, [dev]: (b?.s[dev] ?? 0) + 1 }, t: Math.max(at, (b?.t ?? 0) + 1) })
  for (const [k, v] of now) {
    const b = base?.get(k)
    const part = b && !b.d && same(b.v, v) ? b : { ...next(b), v }
    // A browser that joins may hold old data. We only know how old a tracked job is; for the rest
    // what is already in Drive counts as newer.
    out.set(k, base ? part : { ...part, t: k.startsWith('item:') && plain(v) ? Date.parse(String(v.updated_at)) || 0 : 0 })
  }
  const days = base?.get(DAYS)
  if (days && !days.d && !now.has(DAYS)) out.set(DAYS, same(days.v, DEFAULT_FOLLOW_UP_DAYS) ? days : { ...next(days), v: DEFAULT_FOLLOW_UP_DAYS })
  for (const [k, b] of base ?? []) {
    if (now.has(k) || k === DAYS) continue
    out.set(k, b.d || keep(k) || k.startsWith('tracker:') ? b : { ...next(b), d: 1 })
  }
  return out
}

/** Everything of a kind is gone at once: more likely a cleared browser than many deletions. */
export function looksWiped(base: Doc | null, now: Map<string, Json>): (key: string) => boolean {
  // The whole storage was emptied: the profile or the resume facts are gone, and so is all the rest.
  if (base && ['profile', 'bank', 'contact'].some((k) => base.get(k)?.d !== 1 && base.has(k)) && ![...now.keys()].some((k) => !k.startsWith('app:'))) return () => true
  const gone = ['item:', 'saved:', 'app:'].filter((p) => {
    const had = base ? live(base, p).length : 0
    return had >= 3 && ![...now.keys()].some((k) => k.startsWith(p))
  })
  return (key) => gone.some((p) => key.startsWith(p))
}

// ---- merging ----

/** What two list entries are "the same one" by. */
const keyOf = (x: Json): string => (plain(x) && typeof x.id === 'string' ? `id:${x.id}` : stable(x))
const NOTE = /(^|\.)note$/
const QUIET = /_at$|(^|\.)at$/

/** Combine two values that both changed since `was` (undefined: we don't know what it was). */
export function combine(was: Json | undefined, old: Json | undefined, now: Json | undefined, path: string, lost: Conflict[]): Json | undefined {
  if (same(old, now)) return now
  if (was !== undefined && same(was, old)) return now
  if (was !== undefined && same(was, now)) return old
  if (empty(old)) return now
  if (empty(now)) return old
  if (plain(old) && plain(now)) {
    const w = plain(was) ? was : undefined
    const out: Record<string, Json> = {}
    for (const k of new Set([...Object.keys(now), ...Object.keys(old)])) {
      if (k === '__proto__') continue
      const v = combine(w ? (w[k] ?? null) : undefined, old[k], now[k], path ? `${path}.${k}` : k, lost)
      if (v !== undefined) out[k] = v
    }
    return out
  }
  if (Array.isArray(old) && Array.isArray(now)) {
    const before = new Map((Array.isArray(was) ? was : []).map((x) => [keyOf(x), x]))
    const a = new Map(old.map((x) => [keyOf(x), x]))
    const b = new Map(now.map((x) => [keyOf(x), x]))
    const out: Json[] = []
    for (const [k, x] of b) {
      const o = a.get(k)
      if (o !== undefined) out.push(combine(before.get(k), o, x, `${path}.${k}`, lost) as Json)
      else if (!before.has(k) || !same(before.get(k), x)) out.push(x) // else: removed on the other side
    }
    for (const [k, x] of a) if (!b.has(k) && (!before.has(k) || !same(before.get(k), x))) out.push(x)
    return out
  }
  if (typeof old === 'string' && typeof now === 'string' && NOTE.test(path)) return old.includes(now) ? old : now.includes(old) ? now : `${old}\n${now}`
  if (!QUIET.test(path)) lost.push({ what: path, kept: String(plain(now) || Array.isArray(now) ? stable(now) : now), other: String(plain(old) || Array.isArray(old) ? stable(old) : old) })
  return now
}

function combineApp(a: AppRef, b: AppRef): AppRef {
  if ((a.s === 'sent') !== (b.s === 'sent')) return a.s === 'sent' ? a : b
  return a.u === b.u ? (a.f >= b.f ? a : b) : a.u > b.u ? a : b
}

/** Two versions of one part. `was`: the version both came from, when we still have it. */
function mergePart(key: string, a: Part, b: Part, was: Part | undefined, dev: string, lost: Conflict[]): Part {
  const ab = covers(a.s, b.s)
  const ba = covers(b.s, a.s)
  if (ab && !ba) return a
  if (ba && !ab) return b
  const s = join(a.s, b.s)
  const t = Math.max(a.t, b.t)
  if (!!a.d === !!b.d && same(a.v, b.v)) return { ...a, s, t }
  // Both changed it. Count the combination as a change of our own, so other devices take it.
  const mine = { s: { ...s, [dev]: (s[dev] ?? 0) + 1 }, t }
  if (a.d) return { ...mine, v: b.v } // a change beats a deletion
  if (b.d) return { ...mine, v: a.v }
  const [old, now] = a.t < b.t || (a.t === b.t && stable(a.v) < stable(b.v)) ? [a, b] : [b, a]
  if (key.startsWith('app:')) return { ...mine, v: combineApp(old.v as unknown as AppRef, now.v as unknown as AppRef) as unknown as Json }
  const known = was && !was.d && covers(a.s, was.s) && covers(b.s, was.s) ? was.v : undefined
  const found: Conflict[] = []
  const v = combine(known, old.v, now.v, '', found)
  const name = plain(now.v) && key.startsWith('item:') ? `${String(now.v.title ?? '')} at ${String(now.v.company ?? '')}` : key.replace(/^tracker:/, '')
  lost.push(...found.map((c) => ({ ...c, what: c.what ? `${name}: ${c.what}` : name })))
  return { ...mine, v }
}

export function mergeDocs(a: Doc, b: Doc, base: Doc | null, dev: string, lost: Conflict[]): Doc {
  const out: Doc = new Map(a)
  for (const [k, p] of b) {
    const mine = out.get(k)
    out.set(k, mine ? mergePart(k, mine, p, base?.get(k), dev, lost) : p)
  }
  return out
}

export const sameDoc = (a: Doc, b: Doc) => a.size === b.size && [...a].every(([k, p]) => same(p, b.get(k)))

// ---- as a file ----

const FORMAT = 1
/** Deletions are remembered this long, for devices that have been away. */
const REMEMBER_DELETED = 180 * 86_400_000

export function writeDoc(doc: Doc, now: number): string {
  return JSON.stringify({ jobscoop: FORMAT, parts: [...doc].filter(([, p]) => !p.d || now - p.t < REMEMBER_DELETED) })
}

/** Read a file from Drive. Throws when it is not one of ours. */
export function readDoc(text: string): Doc {
  const d = JSON.parse(text) as { jobscoop?: unknown; parts?: unknown }
  if (typeof d?.jobscoop !== 'number' || !Array.isArray(d.parts)) throw new Error('A file in your Drive is not a JobScoop file.')
  if (d.jobscoop > FORMAT) throw new Error('Your Drive copy was made by a newer JobScoop. Reload this page to update it.')
  const out: Doc = new Map()
  for (const e of d.parts as [string, Part][]) {
    const [k, p] = (Array.isArray(e) ? e : []) as [string?, Part?]
    if (typeof k !== 'string' || !p || !plain(p as unknown) || !plain(p.s as unknown) || typeof p.t !== 'number' || !Object.values(p.s).every(Number.isInteger)) throw new Error('A JobScoop file in your Drive is damaged.')
    out.set(k, p)
  }
  return out
}
