// The full job description and "is it still open?", read from the company's own hiring system
// (the same public addresses as pipeline/tailor/fulljd.py). Sends nothing about the user: only
// the job's own number is in the address. When it can't be read, the saved text is used.
import { jobKey, systemOf } from '../../../shared/job'

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', bull: '•', hellip: '…', middot: '·' }
const decode = (s: string) =>
  s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e: string) => {
    if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all
    const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))
    return n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : ' '
  })

export function htmlToText(html: string, escaped = false): string {
  return decode(
    (escaped ? decode(html) : html)
      .replace(/<\s*(br|\/p|\/div|\/li|\/h\d|\/tr)\b[^>]*>/gi, '\n')
      .replace(/<\s*li\b[^>]*>/gi, '\n- ')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t\u00a0]+/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function split(id: string): { slug: string; job: string } {
  const [, slug = '', ...rest] = id.split(':')
  return { slug: encodeURIComponent(slug), job: rest.join(':') }
}

function address(id: string): string | null {
  const { slug, job } = split(id)
  if (!slug || !job) return null
  switch (systemOf(id)) {
    case 'greenhouse':
      return `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs/${encodeURIComponent(job)}`
    case 'lever':
      return `https://api.lever.co/v0/postings/${slug}/${encodeURIComponent(job)}`
    case 'ashby':
      return `https://api.ashbyhq.com/posting-api/job-board/${slug}`
    case 'keka':
      return /^[a-z0-9-]+$/i.test(slug) ? `https://${slug.toLowerCase()}.keka.com/careers/api/jobs/default/active` : null
    default:
      return null // Zoho Recruit does not let a browser ask
  }
}

export type Posting = { state: 'open'; text: string } | { state: 'closed' } | { state: 'unknown' }

interface Raw {
  content?: string
  descriptionPlain?: string
  additionalPlain?: string
  lists?: { text?: string; content?: string }[]
  jobs?: { id?: string; descriptionPlain?: string }[]
}

export async function readPosting(id: string, fetcher: typeof fetch = fetch): Promise<Posting> {
  const url = address(id)
  if (!url) return { state: 'unknown' }
  try {
    const r = await fetcher(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000) })
    // Only the job's own address says "gone" for the job; Ashby's and Keka's are the whole board's.
    if (r.status === 404 && systemOf(id) !== 'ashby' && systemOf(id) !== 'keka') return { state: 'closed' }
    if (!r.ok) return { state: 'unknown' }
    const d = (await r.json()) as Raw
    if (systemOf(id) === 'keka') {
      if (!Array.isArray(d)) return { state: 'unknown' }
      const job = (d as { id?: number | string; description?: string }[]).find((j) => String(j.id) === split(id).job)
      return job ? { state: 'open', text: htmlToText(String(job.description ?? '')) } : { state: 'closed' }
    }
    if (systemOf(id) === 'greenhouse') return { state: 'open', text: htmlToText(d.content ?? '', true) }
    if (systemOf(id) === 'lever') {
      const parts = [d.descriptionPlain ?? '', ...(d.lists ?? []).map((l) => `${(l.text ?? '').trim()}\n${htmlToText(l.content ?? '')}`), d.additionalPlain ?? '']
      return { state: 'open', text: parts.map((p) => p.trim()).filter(Boolean).join('\n\n') }
    }
    if (!Array.isArray(d.jobs)) return { state: 'unknown' }
    const job = d.jobs.find((j) => jobKey(String(j.id)) === jobKey(split(id).job))
    return job ? { state: 'open', text: String(job.descriptionPlain ?? '').trim() } : { state: 'closed' }
  } catch {
    return { state: 'unknown' }
  }
}

// ---- "Is it still open?" for tracked jobs that left the list: asked at most once a day ----

const KEY = 'jobscoop:open-check'
type Seen = Record<string, { at: number; state: Posting['state'] }>
const DAY = 86_400_000

export function readChecks(): Seen {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

/** Check up to `most` jobs, one after the other. A closed job stays closed and is not asked again. */
export async function checkOpen(ids: string[], now = Date.now(), fetcher: typeof fetch = fetch, most = 10): Promise<Seen> {
  const seen = readChecks()
  const due = ids.filter((id) => systemOf(id) && seen[id]?.state !== 'closed' && !(now - (seen[id]?.at ?? 0) < DAY)).slice(0, most)
  for (const id of due) seen[id] = { at: now, state: (await readPosting(id, fetcher)).state }
  if (due.length) localStorage.setItem(KEY, JSON.stringify(seen))
  return seen
}
