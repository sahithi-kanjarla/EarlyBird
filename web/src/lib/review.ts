// "What changed": every line of the user's own files next to what is on the resume for this job.
import type { Bank, BankEntry, Chosen, Content } from './byok'

export interface ReviewLine {
  /** The user's own words; empty when the line is new. */
  mine: string
  /** What the resume says; empty when the line was left out. */
  now: string
}
export interface ReviewGroup {
  title: string
  lines: ReviewLine[]
}

const sorted = (s: string) => s.split(/: |, /).sort().join()
export type LineKind = 'same' | 'reordered' | 'reworded' | 'left out'
export const lineKind = (l: ReviewLine): LineKind => (l.mine === l.now ? 'same' : !l.now ? 'left out' : sorted(l.mine) === sorted(l.now) ? 'reordered' : 'reworded')

const nameOf = (e: BankEntry) => e.title ?? [e.role, e.org].filter(Boolean).join(' at ')

function entryGroup(e: BankEntry, c: Chosen | undefined): ReviewGroup {
  const used = new Map<number, string>()
  const loose: string[] = []
  c?.bullets.forEach((text, i) => {
    const from = c.from?.[i] ?? e.bullets.indexOf(text)
    if (from >= 0 && !used.has(from)) used.set(from, text)
    else loose.push(text)
  })
  return {
    title: nameOf(e),
    lines: [...e.bullets.map((mine, i) => ({ mine, now: used.get(i) ?? '' })), ...loose.map((now) => ({ mine: '', now }))],
  }
}

export function review(bank: Bank, c: Content): { used: ReviewGroup[]; leftOut: ReviewGroup[] } {
  const used: ReviewGroup[] = []
  const leftOut: ReviewGroup[] = []
  const summaries = (bank.summaries ?? []).map((s) => s.text)
  const own = summaries.includes(c.summary)
  used.push({ title: 'Summary', lines: own || !summaries.length ? [{ mine: own ? c.summary : '', now: c.summary }] : [{ mine: summaries.join('\n'), now: c.summary }] })
  const skills = Object.entries(bank.skills ?? {}).map(([g, items]) => ({ mine: `${g}: ${items.join(', ')}`, now: c.skills.filter(([x]) => x === g).map(([, i]) => `${g}: ${i.join(', ')}`)[0] ?? '' }))
  if (skills.length) used.push({ title: 'Skills', lines: skills })
  const lists = [
    [bank.experience ?? [], c.experience],
    [bank.projects ?? [], c.projects],
  ] as const
  for (const [all, chosen] of lists) {
    for (const x of chosen) used.push(entryGroup(x.entry, x))
    for (const e of all) if (!chosen.some((x) => x.entry.id === e.id)) leftOut.push(entryGroup(e, undefined))
  }
  const ach = (bank.achievements ?? []).map((a) => ({ mine: a.text, now: c.achievements.includes(a.text) ? a.text : '' }))
  if (ach.length) used.push({ title: 'Achievements', lines: ach })
  return { used, leftOut }
}

export function reviewCounts(groups: ReviewGroup[]) {
  const all = groups.flatMap((g) => g.lines)
  const count = (...kinds: LineKind[]) => all.filter((l) => kinds.includes(lineKind(l))).length
  return { same: count('same', 'reordered'), reworded: count('reworded'), leftOut: count('left out') }
}
