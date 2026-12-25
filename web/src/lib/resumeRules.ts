// The user's own resume rules, set with switches. They choose, order or leave out what is in the
// user's files, and never add a word to it. Kept in this browser.
import type { Bank, BankEntry, Chosen, Content } from './byok'

export const SECTIONS = ['summary', 'education', 'skills', 'experience', 'projects', 'achievements'] as const
export type Section = (typeof SECTIONS)[number]
export const SECTION_LABEL: Record<Section, string> = { summary: 'Summary', education: 'Education', skills: 'Technical Skills', experience: 'Experience', projects: 'Projects', achievements: 'Leadership & Achievements' }

export interface ResumeRules {
  /** Entries that are on every resume, and entries that never are, by id. */
  always: string[]
  never: string[]
  order: Section[]
  hide: Section[]
}
export const NO_RULES: ResumeRules = { always: [], never: [], order: [...SECTIONS], hide: [] }

const KEY = 'jobscoop:resume-rules'
export function tidyRules(v: unknown): ResumeRules {
  const d = (v ?? {}) as Partial<Record<keyof ResumeRules, unknown>>
  const texts = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter((i): i is string => typeof i === 'string'))] : [])
  const known = (x: unknown) => texts(x).filter((s): s is Section => (SECTIONS as readonly string[]).includes(s))
  const order = known(d.order)
  const never = texts(d.never)
  return { always: texts(d.always).filter((id) => !never.includes(id)), never, order: [...order, ...SECTIONS.filter((s) => !order.includes(s))], hide: known(d.hide) }
}
export function loadRules(): ResumeRules {
  try {
    return tidyRules(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return NO_RULES
  }
}
export const saveRules = (r: ResumeRules) => localStorage.setItem(KEY, JSON.stringify(tidyRules(r)))

/** The user's files without what should never be used. Also what an AI gets to see. */
export function bankFor(bank: Bank, r: ResumeRules): Bank {
  const ok = (e: BankEntry) => !r.never.includes(e.id)
  return { ...bank, experience: bank.experience?.filter(ok), projects: bank.projects?.filter(ok) }
}

/** What was chosen for the job, changed by the rules. Entries keep the order of the user's files
 *  for jobs; projects the user always wants come first. */
export function applyRules(bank: Bank, c: Content, r: ResumeRules, bullets: (e: BankEntry) => string[]): Content {
  const pinned = new Set(r.always)
  const add = (all: BankEntry[], chosen: Chosen[]): Chosen[] => [
    ...chosen.filter((x) => !r.never.includes(x.entry.id)),
    ...all.filter((e) => pinned.has(e.id) && !chosen.some((x) => x.entry.id === e.id)).map((entry) => ({ entry, bullets: bullets(entry) })),
  ]
  const jobs = bank.experience ?? []
  const place = (x: Chosen) => jobs.findIndex((e) => e.id === x.entry.id)
  const projects = add(bank.projects ?? [], c.projects)
  const off = (s: Section) => r.hide.includes(s)
  return {
    // "[summary: ...]" is a note for the user when their files have none. It never goes on a page.
    summary: off('summary') || /^\[.*\]$/s.test(c.summary.trim()) ? '' : c.summary,
    skills: off('skills') ? [] : c.skills,
    experience: off('experience') ? [] : add(jobs, c.experience).sort((a, b) => place(a) - place(b)),
    projects: off('projects') ? [] : [...projects.filter((x) => pinned.has(x.entry.id)), ...projects.filter((x) => !pinned.has(x.entry.id))],
    achievements: off('achievements') ? [] : c.achievements,
  }
}

/** The same order and hidden sections for the LaTeX version. */
export function orderTex(tex: string, r: ResumeRules): string {
  const parts = tex.split(/^(?=\\section\*\{)/m)
  const end = parts[parts.length - 1].indexOf('\\end{document}')
  if (parts.length < 2 || end < 0) return tex
  const tail = parts[parts.length - 1].slice(end)
  parts[parts.length - 1] = parts[parts.length - 1].slice(0, end)
  const by = (s: Section) => parts.slice(1).find((p) => p.startsWith(`\\section*{${SECTION_LABEL[s].replace('&', '\\&')}}`))
  const body = r.order.flatMap((s) => (r.hide.includes(s) ? [] : [by(s)])).filter((p): p is string => !!p && !/^\\section\*\{Summary\}\s*$/.test(p))
  return `${parts[0]}${body.join('')}${tail}`
}
