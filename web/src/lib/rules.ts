// Matching rules shared with the pipeline (data/match_rules.json, read by pipeline/rules.py).
import raw from '../../../data/match_rules.json'

export interface Role {
  key: string
  label: string
  triggers: string[]
  title: RegExp
  exclusive: boolean
}

export interface Rules {
  skills: Record<string, RegExp>
  skillAliases: Record<string, string>
  domains: Record<string, { label: string; triggers: string[]; pattern: RegExp }>
  roles: Role[]
  dealbreakers: { triggers: string[]; title: RegExp }[]
  serviceTypes: Set<string>
  remoteRegions: RegExp
  fxToInr: Record<string, number>
}

const re = (p: string) => new RegExp(p, 'i')

function build(): Rules {
  return {
    skills: Object.fromEntries(Object.entries(raw.skills).map(([k, p]) => [k, re(p)])),
    skillAliases: Object.fromEntries(Object.entries(raw.skill_aliases).map(([k, v]) => [k.toLowerCase(), v])),
    domains: Object.fromEntries(
      Object.entries(raw.domains).map(([k, d]) => [k, { label: d.label, triggers: d.triggers, pattern: re(d.pattern) }]),
    ),
    roles: raw.roles.map((r) => ({ key: r.key, label: r.label, triggers: r.triggers, title: re(r.title), exclusive: 'exclusive' in r && !!r.exclusive })),
    dealbreakers: raw.dealbreaker_expansions.map((d) => ({ triggers: d.triggers, title: re(d.title) })),
    serviceTypes: new Set(raw.service_types),
    remoteRegions: re(raw.remote_regions),
    fxToInr: Object.fromEntries(Object.entries(raw.fx_to_inr).filter(([k]) => !k.startsWith('_'))) as Record<string, number>,
  }
}

export const RULES: Rules = build()

/** Lowercase, with dashes, slashes and punctuation made single spaces (same as pipeline/rules.py). */
export function norm(text: string): string {
  return text
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/[-_/|,()[\]:;!?]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ')
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** `phrase` appears in `text` as whole words. */
export function hasPhrase(text: string, phrase: string): boolean {
  const p = norm(phrase)
  if (!p) return false
  return new RegExp(`(?<![a-z0-9])${escape(p)}(?![a-z0-9])`).test(norm(text))
}
