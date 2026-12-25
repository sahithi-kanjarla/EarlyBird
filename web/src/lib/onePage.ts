// Exactly one page, and a well used one: the browser's version of pipeline/tailor/fit.py.
// There is no LaTeX here, so the page is estimated by counting printed lines. Too long: leave
// out the least useful line. Too short: add more of the user's own material. Never made up.
import type { Bank, BankEntry, Chosen, Content } from './byok'

const LINE = 118
const PAGE_LINES = 65
/** A page this full needs nothing more; under ENOUGH, with nothing left to add, we say so. */
const FULL = 0.93
const ENOUGH = 0.75
export const MAX_BULLETS = 6
export const MAX_PROJECTS = 5

const linesOf = (text: string, width: number) => Math.ceil(text.replace(/\*\*/g, '').length / width)

export interface PageSize {
  lines: number // printed lines on the page
  chars: number // characters in a line
}

const CM: Record<string, number> = { in: 2.54, cm: 1, mm: 0.1, pt: 0.03515 }

/** The page the template asks for: paper, margins and font size, against 10pt on A4 with
 *  0.45in and 0.6in margins, which was measured with pdflatex (docs/tailoring.md). */
export function pageSize(template: string): PageSize {
  const code = template.replace(/(^|[^\\])%.*$/gm, '$1')
  const options = /\\documentclass\s*\[([^\]]*)\]/.exec(code)?.[1] ?? ''
  const pt = Number(/(\d+)pt/.exec(options)?.[1] ?? 10)
  const geometry = [...code.matchAll(/\\usepackage\s*\[([^\]]*)\]\s*\{geometry\}|\\geometry\{([^}]*)\}/g)].map((m) => m[1] ?? m[2]).join(',')
  if (!geometry) return { lines: PAGE_LINES * (10 / pt), chars: LINE * (10 / pt) }
  const letter = /letterpaper/.test(`${options},${geometry}`)
  const [w, h] = letter ? [21.59, 27.94] : [21, 29.7]
  const read = (...names: string[]) => {
    for (const n of names) {
      const m = new RegExp(`(?:^|[,\\s])${n}\\s*=\\s*([\\d.]+)\\s*(in|cm|mm|pt)`).exec(geometry)
      if (m) return Number(m[1]) * CM[m[2]]
    }
    return 2.54
  }
  const tall = h - read('top', 'tmargin', 'vmargin', 'margin') - read('bottom', 'bmargin', 'vmargin', 'margin')
  const wide = w - read('left', 'lmargin', 'hmargin', 'margin') - read('right', 'rmargin', 'hmargin', 'margin')
  const size = pt >= 12 ? 1.2 : pt >= 11 ? 1.1 : 1
  return { lines: (PAGE_LINES * (tall / 27.41)) / (pt >= 12 ? 1.21 : pt >= 11 ? 1.13 : 1), chars: (LINE * (wide / 17.95)) / size }
}

const A4: PageSize = { lines: PAGE_LINES, chars: LINE }

export function estimateLines(bank: Bank, c: Content, page: PageSize = A4): number {
  let n = 4 // name, contact lines, gap
  const section = 1.7
  n += section + linesOf(c.summary, page.chars)
  if (bank.education?.length) n += section + 2 * bank.education.length
  if (c.skills.length) n += section + c.skills.reduce((s, [g, items]) => s + linesOf(`${g}: ${items.join(', ')}`, page.chars), 0)
  const entries = [...c.experience.map((e) => [e, 2] as const), ...c.projects.map((p) => [p, 1] as const)]
  n += (c.experience.length ? section : 0) + (c.projects.length ? section : 0)
  for (const [e, head] of entries) n += head + 0.5 + e.bullets.reduce((s, b) => s + linesOf(b, page.chars - 4), 0)
  if (c.achievements.length) n += section + c.achievements.reduce((s, a) => s + linesOf(a, page.chars - 4), 0)
  return n
}

/** What is true but not on the page yet, most useful first. */
export interface Extras {
  /** More bullets for an entry already chosen, by entry id. */
  bullets: { id: string; text: string }[]
  related: Chosen[]
  achievements: string[]
  skills: [string, string[]][]
  jobs: Chosen[]
  unrelated: Chosen[]
}

export interface Fit {
  content: Content
  cut: string[]
  /** How much of the page is used, 0 to 1 (estimated). */
  full: number
  /** Says so when the profile has too little for a full page. */
  short: string
}

const copyEntry = (e: Chosen): Chosen => ({ ...e, bullets: [...e.bullets], ...(e.from && { from: [...e.from] }) })
const copy = (c: Content): Content => ({
  summary: c.summary,
  skills: c.skills.map(([g, items]) => [g, [...items]]),
  experience: c.experience.map(copyEntry),
  projects: c.projects.map(copyEntry),
  achievements: [...c.achievements],
})

const name = (e: BankEntry) => e.title ?? `${e.role ?? ''} at ${e.org ?? ''}`

/** Cut or fill the content until it is one full page. `score` says how related an entry is to
 *  the job; bullets are expected best first; achievements in `always` go last. `measure` replaces
 *  the estimate where the real height is known (resumePdf.ts), in the unit of `page.lines`.
 *  `keep`: entries the user always wants. They may lose bullets, never their place. */
export function fitPage(bank: Bank, start: Content, extras: Extras, score: (e: BankEntry) => number, page: PageSize = A4, measure?: (c: Content) => number, keep: string[] = []): Fit {
  const c = copy(start)
  const cut: string[] = []
  const always = new Set((bank.achievements ?? []).filter((a) => a.include === 'always').map((a) => a.text))
  const size = () => (measure ? measure(c) : estimateLines(bank, c, page))

  const dropBullet = (keep: number) => {
    const pool = [...c.experience, ...c.projects].filter((p) => p.bullets.length > keep)
    if (!pool.length) return false
    const p = pool.reduce((a, b) => (score(b.entry) / b.bullets.length < score(a.entry) / a.bullets.length ? b : a))
    cut.push(p.bullets.pop()!)
    p.from?.pop()
    return true
  }
  const dropAchievement = (keep: number, optional = false) => {
    if (c.achievements.length <= keep) return false
    const i = c.achievements.findLastIndex((a) => !always.has(a))
    if (i < 0 && optional) return false
    cut.push(...c.achievements.splice(i < 0 ? c.achievements.length - 1 : i, 1))
    return true
  }
  const dropProject = (least: number) => {
    if (c.projects.length <= least) return false
    const i = c.projects.findLastIndex((p) => !keep.includes(p.entry.id))
    if (i < 0) return false
    cut.push(`project: ${name(c.projects.splice(i, 1)[0].entry)}`)
    return true
  }
  const dropJob = (least: number) => {
    if (c.experience.length <= least) return false
    const free = c.experience.filter((e) => !keep.includes(e.entry.id))
    if (!free.length) return false
    const low = Math.min(...free.map((e) => score(e.entry)))
    const i = c.experience.findLastIndex((e) => free.includes(e) && score(e.entry) === low)
    cut.push(`job: ${name(c.experience.splice(i, 1)[0].entry)}`)
    return true
  }
  const cutWeakest = () =>
    dropAchievement(0, true) ||
    dropBullet(3) ||
    dropAchievement(4) ||
    dropBullet(2) ||
    dropProject(2) ||
    dropJob(4) ||
    dropAchievement(1) ||
    dropJob(2) ||
    dropProject(1) ||
    dropBullet(1) ||
    dropJob(1) ||
    dropAchievement(0) ||
    (c.skills.length > 1 && !!c.skills.pop()) ||
    dropProject(c.experience.length ? 0 : 1)

  while (size() > page.lines && cutWeakest());

  if (!cut.length) {
    /** Do it, and take it back if the page would run over. */
    const attempt = (add: () => () => void) => {
      if (size() >= FULL * page.lines) return
      const undo = add()
      if (size() > page.lines) undo()
    }
    const push = <T>(list: T[], item: T) => () => {
      list.push(item)
      return () => void list.pop()
    }
    for (const b of extras.bullets) {
      const owner = [...c.experience, ...c.projects].find((e) => e.entry.id === b.id)
      if (!owner || owner.bullets.length >= MAX_BULLETS) continue
      attempt(() => {
        owner.bullets.push(b.text)
        owner.from?.push(owner.entry.bullets.indexOf(b.text)) // `from` keeps step with `bullets`
        return () => {
          owner.bullets.pop()
          owner.from?.pop()
        }
      })
    }
    const project = (p: Chosen) => c.projects.length < MAX_PROJECTS && attempt(push(c.projects, { ...p, bullets: [...p.bullets] }))
    extras.related.forEach(project)
    for (const a of extras.achievements) attempt(push(c.achievements, a))
    for (const [group, items] of extras.skills)
      attempt(() => {
        const before = c.skills
        const row = c.skills.find(([g]) => g === group)
        c.skills = row ? c.skills.map((r) => (r === row ? [group, [...r[1], ...items].slice(0, 10)] : r)) : [...c.skills, [group, items.slice(0, 10)]]
        return () => void (c.skills = before)
      })
    for (const j of extras.jobs) attempt(push(c.experience, { ...j, bullets: [...j.bullets] }))
    extras.unrelated.forEach(project)
  }
  const full = Math.min(1, size() / page.lines)
  return { content: c, cut, full, short: full < ENOUGH ? `Your profile fills about ${Math.round(full * 20) * 5}% of the page. Add more real projects, jobs or points on your Profile page. We never pad it.` : '' }
}
