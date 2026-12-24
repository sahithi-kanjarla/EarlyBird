import { parse } from 'yaml'
import type { Details } from './types.ts'

const text = (v: unknown): string =>
  typeof v === 'string' || typeof v === 'number' ? String(v).trim() : ''

/** Details found in a JobScoop `profile.yaml`. Only what the file says; the rest stays out. */
export function fromProfile(yaml: string): Partial<Details> {
  const p = parse(yaml) as Record<string, unknown> | null
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('This is not a profile file')
  const links = (p.links ?? {}) as Record<string, unknown>
  const words = text(p.name).split(/\s+/).filter(Boolean)
  const [degree = '', ...field] = text(p.degree).split(',')
  const found: Partial<Details> = {
    firstName: words.length > 1 ? words.slice(0, -1).join(' ') : (words[0] ?? ''),
    lastName: words.length > 1 ? words[words.length - 1] : '',
    email: text(p.email),
    phone: text(p.phone),
    city: text(p.home_city),
    linkedin: text(links.linkedin),
    github: text(links.github),
    portfolio: text(links.portfolio) || text(links.website),
    degree: degree.trim(),
    fieldOfStudy: field.join(',').trim(),
    gradYear: text(p.grad_year),
    cgpa: text(p.cgpa),
    skills: Array.isArray(p.skills) ? p.skills.map(text).filter(Boolean).join(', ') : text(p.skills),
  }
  return Object.fromEntries(Object.entries(found).filter(([, v]) => v))
}
