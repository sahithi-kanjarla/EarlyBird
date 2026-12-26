// What the profile already knows, in the words of a form. Sent to the Apply Helper with a
// resume, so nobody types the same details twice. The helper never sends any of it back.
import type { ProfileDetails } from '../../../shared/messages'
import type { Bank } from './byok'
import type { Profile } from './profile'
import type { Header } from './resumeHeader'

const COLLEGE = /\b(b\.?\s?tech|b\.?\s?e\b|m\.?\s?tech|bachelor|master|b\.?\s?sc|m\.?\s?sc|bca|mca|mba|b\.?\s?com|degree|ph\.?d)/i
const WHEN = /\b[a-z]{3,9}\.?,?\s+(?:19|20)\d\d\b|\b\d{1,2}\/(?:19|20)\d\d\b/gi

/** "Aug 2022 - Jun 2026" as its two ends. Only what is written: "2022 - 2026" has no months. */
export function courseDates(dates: string): { start: string; end: string } {
  const found = dates.match(WHEN) ?? []
  if (found.length >= 2) return { start: found[0]!, end: found[1]! }
  if (found.length === 1 && /present|now|current/i.test(dates)) return { start: found[0], end: '' }
  return { start: '', end: '' }
}
export const mainSchool = (bank: Bank | null) => bank?.education?.find((e) => COLLEGE.test(e.degree)) ?? bank?.education?.[0]

export function helperDetails(bank: Bank | null, profile: Profile | null, header: Header | null): ProfileDetails {
  const bits = header?.lines.flat() ?? []
  const url = (re: RegExp) => bits.find((b) => b.url && re.test(b.url))?.url || (Object.values((profile?.links ?? {}) as Record<string, unknown>).find((u): u is string => typeof u === 'string' && re.test(u)) ?? '')
  const mail = bits.map((b) => /[^\s|:]+@[^\s|]+\.\w+/.exec(b.url ?? b.text)?.[0] ?? '').find(Boolean) ?? ''
  const phone = bits.map((b) => /\+?\d[\d\s()-]{8,}\d/.exec(b.text)?.[0] ?? '').find(Boolean) ?? ''
  const words = (bank?.person?.name || profile?.name || header?.name || '').trim().split(/\s+/).filter(Boolean)
  const school = mainSchool(bank)
  const [degree = '', ...field] = (school?.degree || profile?.degree || '').split(/,| in (?=[A-Z])/)
  const { start, end } = courseDates(school?.dates ?? '')
  const all: Required<ProfileDetails> = {
    firstName: words.length > 1 ? words.slice(0, -1).join(' ') : (words[0] ?? ''),
    lastName: words.length > 1 ? words[words.length - 1] : '',
    email: mail,
    phone,
    city: profile?.home_city ?? '',
    linkedin: url(/linkedin\.com/i),
    github: url(/github\.com\/[^/]+\/?$/i),
    portfolio: '',
    college: school?.school ?? '',
    degree: degree.trim(),
    fieldOfStudy: field.join(',').trim(),
    eduStart: start,
    eduEnd: end,
    gradYear: String(profile?.grad_year ?? '') || (/((?:19|20)\d\d)\D*$/.exec(school?.dates ?? '')?.[1] ?? ''),
    cgpa: profile?.cgpa || (/cgpa\D*([\d.]+(?:\s*\/\s*\d+)?)/i.exec((school?.detail ?? '').replace(/\*/g, ''))?.[1] ?? ''),
    skills: Object.values(bank?.skills ?? {}).flat().join(', ').slice(0, 4000),
  }
  return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.trim().slice(0, k === 'skills' ? 4000 : 500)]).filter(([, v]) => v))
}
