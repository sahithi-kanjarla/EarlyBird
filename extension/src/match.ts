import { questionKey } from './scan.ts'
import type { DetailKey, Details, Question, SavedAnswers } from './types.ts'

/** What to do with a question. `sure` answers are shown green, the others "please check". */
export type Answer =
  | { do: 'fill'; value: string; sure: boolean; note: string }
  | { do: 'resume' }
  | { do: 'yours'; note: string }
  | { do: 'leave'; note: string }

// Never answered for the user, not even from a saved answer.
const PERSONAL =
  /\b(gender|sex|pronouns?|race|racial|ethnic\w*|hispanic|latin[oax]|caste|religio\w+|disab\w+|veterans?|military status|sexual orientation|transgender|lgbt\w*|marital|age (range|group|bracket)|your age|how old|date of birth|birth ?date|pregnan\w+|medical|health condition|criminal|convict\w*|felony)\b/i
const CONSENT =
  /\b(i|you) (have read|hereby|agree|consent|acknowledge|certify|confirm|accept|understand|authori[sz]e|declare)\b|\b(do|by) (you )?(agree|consent|checking|ticking|clicking|submitting|typing|signing)\b|\b(privacy (policy|notice|statement)|terms (and|&|of)|nda|non[- ]disclosure|arbitration|signature|background check|drug test|gdpr|data (processing|retention)|consent)\b/i

/** Rules on the question's words. `whole` must be the whole question; `part` is a weaker match. */
interface Rule {
  key: DetailKey | 'fullName'
  whole?: RegExp
  part?: RegExp
  check?: string
}
const RULES: Rule[] = [
  { key: 'preferredName', whole: /(what is your )?preferred (first )?name/ },
  { key: 'firstName', whole: /(legal |your )?(first|given|fore) ?names?( as per .*)?/ },
  { key: 'lastName', whole: /(legal |your )?(last|family|sur) ?names?( as per .*)?/ },
  { key: 'fullName', whole: /(your |full |legal |candidate |full legal |legal full )?name/ },
  { key: 'email', whole: /(your |personal |confirm |contact )*(e ?mail)( address| id)?/ },
  { key: 'phone', whole: /(your |mobile |phone |contact |telephone |cell |whatsapp )*(phone|mobile|number|telephone|cell)( number| no)?/ },
  { key: 'linkedin', whole: /(your |please (provide|share) your )?linke?d ?in( profile)?( url| link)?( profile)?/, part: /^(please )?(share|provide|add|enter|paste) .*\blinke?d ?in (profile|url|link)\b/ },
  { key: 'github', whole: /(your |please (provide|share) your )?git ?hub( git ?lab)?( profile)?( url| link)?/, part: /^(please )?(share|provide|add|enter|paste) .*\bgit ?hub (profile|url|link)\b/ },
  { key: 'portfolio', whole: /(your )?(personal )?(portfolio|website|site)( website| url| link| or website)*/ },
  { key: 'city', whole: /(your |current |present )*(location|city)( city)?/, part: /^where are you (currently )?(based|located|living)|^(what is|which) (your|is your) current (location|city)|^which city/ },
  { key: 'country', whole: /(your |current )*country( of residence)?/ },
  { key: 'college', whole: /(your |current )*(school|university|college|institution|college name|university name|school name|college university|university college)( name)?/ },
  { key: 'degree', whole: /(your |highest )*(degree|qualification|level of education|education level)( obtained)?/ },
  { key: 'fieldOfStudy', whole: /(your )?(field of study|discipline|major|specialization|specialisation|branch|area of study)/ },
  { key: 'gradYear', whole: /(what is )?(the |your )*(year of (passing|passing out|graduation)|(expected )?graduation year|passing year|passout year|year you graduated)/ },
  { key: 'cgpa', whole: /(your |current |overall )*(c?gpa)( score)?/ },
  { key: 'currentCompany', whole: /(your |name of your )*(current|most recent|current or most recent|current previous) (company|employer|organi[sz]ation)( name)?|what is the name of your current employer/ },
  { key: 'currentTitle', whole: /(what is )?(your )?(current|most recent) (job )?(title|role|designation)/ },
  { key: 'noticePeriod', part: /\bnotice period\b|^how (soon|quickly) (can|could|would) you (be able to )?(join|start)\b/, check: 'Check the notice period fits this form' },
  { key: 'expectedPay', part: /\b(expected|desired|target)\b.*\b(salary|compensation|ctc|pay|remuneration)\b|\b(salary|compensation|pay|ctc) expectations?\b/, check: 'Check the amount, currency and period' },
  { key: 'currentPay', part: /\b(current|present)\b.*\b(salary|compensation|ctc|pay|remuneration)\b/, check: 'Check the amount, currency and period' },
  { key: 'yearsExperience', whole: /(what is )?(the |your )*total (years|number of years)( of)?( work| professional| relevant)? experience( in years)?|total( work)? experience( in years)?|how many (total )?years of (total |work |professional )*experience do you have( in total)?/, check: 'Check the years' },
  { key: 'relocate', part: /\b(willing|open|able|ready)\b.*\brelocat/, check: 'Check the place this job is in' },
]
export const NAMES: Record<DetailKey | 'fullName', string> = {
  firstName: 'first name', lastName: 'last name', fullName: 'name', preferredName: 'preferred name',
  email: 'email', phone: 'phone', city: 'city', country: 'country', linkedin: 'LinkedIn link',
  github: 'GitHub link', portfolio: 'portfolio link', college: 'college', degree: 'degree',
  fieldOfStudy: 'field of study', gradYear: 'graduation year', cgpa: 'CGPA', currentCompany: 'current company',
  currentTitle: 'current job title', yearsExperience: 'years of experience', noticePeriod: 'notice period',
  currentPay: 'current pay', expectedPay: 'expected pay', workCountries: 'countries you can work in',
  relocate: 'answer about moving',
}
const COUNTRIES: [string, RegExp][] = [
  ['india', /\bindia\b/i],
  ['united states', /\b([Uu]nited [Ss]tates|USA?|U\.S)\b/],
  ['united kingdom', /\b(united kingdom|uk|u\.k)\b/i],
  ['canada', /\bcanada\b/i], ['australia', /\baustralia\b/i], ['singapore', /\bsingapore\b/i],
  ['germany', /\bgermany\b/i], ['ireland', /\bireland\b/i], ['netherlands', /\bnetherlands\b/i],
  ['united arab emirates', /\b(united arab emirates|uae|dubai)\b/i],
]
const ALIASES: Record<string, string> = {
  us: 'united states', usa: 'united states', 'u.s.': 'united states', uk: 'united kingdom', uae: 'united arab emirates',
}

/** Work permission, only when the question names a country: "the country of this role" is not
 *  something the form tells us, so that one is left to the user. */
function workPermission(label: string, details: Details): Answer | null {
  const sponsor = /\bsponsor/i.test(label)
  const allowed = /\b(authori[sz]ed|eligible|right|permitted|permission|legally|work permit)\b/i.test(label) && /\bwork/i.test(label)
  if (!sponsor && !allowed) return null
  const named = COUNTRIES.filter(([, re]) => re.test(label)).map(([c]) => c)
  if (named.length !== 1) return { do: 'leave', note: 'About work permission: please answer it yourself' }
  if (!details.workCountries) return { do: 'leave', note: `Add your ${NAMES.workCountries} in Settings` }
  const mine = details.workCountries.toLowerCase().split(/[,;]/).map((c) => c.trim()).map((c) => ALIASES[c] ?? c)
  const can = mine.includes(named[0])
  // "Can you work in India without sponsorship?" asks about permission, not about needing a visa.
  const asksPermission = !sponsor || (allowed && /\bwithout\b/i.test(label))
  if (allowed && sponsor && !asksPermission) return { do: 'leave', note: 'Asks two things at once: please answer it yourself' }
  return { do: 'fill', value: can === asksPermission ? 'Yes' : 'No', sure: false, note: `From “${NAMES.workCountries}” in Settings` }
}

const wholeMatch = (re: RegExp, s: string): boolean => new RegExp(`^(?:${re.source})$`).test(s)

export function answerFor(q: Question, details: Details, saved: SavedAnswers, hasResume: boolean): Answer {
  const text = `${q.label} ${q.kind === 'tick' ? q.options.join(' ') : ''}`
  if (PERSONAL.test(text)) return { do: 'yours', note: 'Personal question: only you should answer this' }
  if (CONSENT.test(text) || q.kind === 'tick') return { do: 'yours', note: 'Agreement: read it and decide yourself' }
  const key = questionKey(q.label)
  if (q.kind === 'file') {
    if (!/\b(resume|résumé|cv|curriculum)\b/i.test(q.label)) return { do: 'leave', note: 'Attach this yourself if you want to' }
    return hasResume ? { do: 'resume' } : { do: 'leave', note: 'Add your resume in Settings' }
  }
  if (q.kind === 'checks') return { do: 'leave', note: 'Tick the ones that are true for you' }
  const mine = saved[key]
  if (mine) return { do: 'fill', value: mine.answer, sure: false, note: 'Your saved answer: check it fits this company' }
  const work = workPermission(q.label, details)
  if (work) return work
  for (const rule of RULES) {
    const whole = !!rule.whole && wholeMatch(rule.whole, key)
    if (!whole && !rule.part?.test(key)) continue
    const value = rule.key === 'fullName' ? `${details.firstName} ${details.lastName}`.trim() : details[rule.key]
    if (!value) return { do: 'leave', note: `Add your ${NAMES[rule.key]} in Settings` }
    const sure = whole && !rule.check
    return { do: 'fill', value, sure, note: sure ? '' : (rule.check ?? 'Check this answers the question') }
  }
  return { do: 'leave', note: q.required ? 'Please answer this one' : '' }
}

/** Never offered for saving: personal, legal, files and lists of tick boxes. */
export const maySave = (q: Question): boolean =>
  !['file', 'tick', 'checks'].includes(q.kind) && !!q.label && !PERSONAL.test(q.label) && !CONSENT.test(q.label)

/** Which option says `value`; -1 when none or more than one could. */
/** Short forms some place lists use for a country (Lever writes "Hyderabad, Telangana, IND"). */
const CODES: Record<string, string[]> = {
  india: ['ind'], 'united states': ['usa', 'us'], usa: ['united states', 'us'], 'united kingdom': ['gbr', 'uk'],
  uk: ['united kingdom', 'gbr'], canada: ['can'], germany: ['deu'], singapore: ['sgp'], australia: ['aus'],
  ireland: ['irl'], netherlands: ['nld'], 'united arab emirates': ['are', 'uae'],
}

export function pickOption(options: string[], value: string, near = ''): number {
  const want = questionKey(value)
  if (!want) return -1
  const keys = options.map(questionKey)
  const only = (test: (k: string) => boolean): number => {
    const hits = keys.flatMap((k, i) => (test(k) ? [i] : []))
    return hits.length === 1 ? hits[0] : -1
  }
  const exact = keys.indexOf(want)
  if (exact >= 0) return exact
  const place = questionKey(near)
  if (place) {
    const names = [place, ...(CODES[place] ?? [])]
    const inCountry = keys.findIndex((k) => k.startsWith(`${want} `) && names.some((n) => k.endsWith(` ${n}`)))
    if (inCountry >= 0) return inCountry
  }
  return only((k) => k.startsWith(`${want} `))
}
