// Matching rules shared with the pipeline (data/match_rules.json, read by pipeline/rules.py).
import raw from '../../../data/match_rules.json'

export interface Role {
  key: string
  label: string
  triggers: string[]
  title: RegExp
  exclusive: boolean
  also: string[] // roles someone asking for this one also means: HR, recruiting
  team: boolean // after the role it only names a team: "Data Engineer, Marketing"
}

export interface Rules {
  skills: Record<string, RegExp>
  skillAliases: Record<string, string>
  sameSkill: Set<string>[] // names that mean exactly the same skill
  domains: Record<string, { label: string; triggers: string[]; pattern: RegExp }>
  roles: Role[]
  dealbreakers: { triggers: string[]; title: RegExp }[]
  serviceTypes: Set<string>
  remoteRegions: RegExp
  fxToInr: Record<string, number>
  broadSkills: Set<string>
}

const re = (p: string) => new RegExp(p, 'i')

function build(): Rules {
  return {
    skills: Object.fromEntries(Object.entries(raw.skills).map(([k, p]) => [k, re(p)])),
    skillAliases: Object.fromEntries(Object.entries(raw.skill_aliases).map(([k, v]) => [k.toLowerCase(), v])),
    sameSkill: raw.same_skill.map((names) => new Set(names)),
    domains: Object.fromEntries(
      Object.entries(raw.domains).map(([k, d]) => [k, { label: d.label, triggers: d.triggers, pattern: re(d.pattern) }]),
    ),
    roles: raw.roles.map((r) => ({ key: r.key, label: r.label, triggers: r.triggers, title: re(r.title), exclusive: 'exclusive' in r && !!r.exclusive, also: 'also' in r ? (r.also as string[]) : [], team: 'team' in r && !!r.team })),
    dealbreakers: raw.dealbreaker_expansions.map((d) => ({ triggers: d.triggers, title: re(d.title) })),
    serviceTypes: new Set(raw.service_types),
    remoteRegions: re(raw.remote_regions),
    broadSkills: new Set(raw.broad_skills),
    fxToInr: Object.fromEntries(Object.entries(raw.fx_to_inr).filter(([k]) => !k.startsWith('_'))) as Record<string, number>,
  }
}

export const RULES: Rules = build()

/** Remember a function's answers by its text: the same titles, places and skills come up for
 *  every job, on every ranking. The memory is emptied when it grows large. */
export function remember<T>(fn: (text: string) => T, most = 20_000): (text: string) => T {
  const seen = new Map<string, T>()
  return (text) => {
    if (seen.has(text)) return seen.get(text)!
    if (seen.size >= most) seen.clear()
    const out = fn(text)
    seen.set(text, out)
    return out
  }
}

/** Lowercase, with dashes, slashes and punctuation made single spaces (same as pipeline/rules.py). */
export const norm = remember((text: string): string =>
  text
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/[-_/|,()[\]:;!?]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .join(' '),
)

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const phrasePattern = remember((p: string) => new RegExp(`(?<![a-z0-9])${escape(p)}(?![a-z0-9])`))

/** `phrase` appears in `text` as whole words. */
export function hasPhrase(text: string, phrase: string): boolean {
  const p = norm(phrase)
  return !!p && phrasePattern(p).test(norm(text))
}
