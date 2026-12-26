import { educationDate } from './education.ts'
import { clean, exactKey, questionKey } from './scan.ts'
import type { DetailKey, Details, Question, SavedAnswers, Store } from './types.ts'

/** What to do with a question. `sure` answers are shown green, the others "please check". */
export type Answer =
  | { do: 'fill'; value: string; sure: boolean; note: string; /** Other true ways to say it, for lists. */ also?: string[]; /** Saved or approved by the user for this question. */ mine?: boolean; /** True for this job only. */ once?: boolean; /** Put right what the site guessed from the resume. */ fix?: boolean }
  | { do: 'letter' }
  | { do: 'resume' }
  | { do: 'yours'; note: string }
  | { do: 'leave'; note: string }

// Never answered for the user, not even from a saved answer.
const PERSONAL =
  /\b(gender|sex|pronouns?|race|racial|ethnic\w*|hispanic|latin[oax]|caste|religio\w+|disab\w+|veterans?|military status|sexual orientation|transgender|lgbt\w*|marital|age (range|group|bracket)|your age|how old|(at least|over|above) (18|21)|(18|21) years|date of birth|birth ?date|pregnan\w+|medical|health condition|criminal|convict\w*|felony|arrest\w*|citizen\w*|nationality|aadha?ar|pan (card|number)|passport|social security|ssn|blood group|(father|mother|spouse|husband|wife)('?s)?|accommodations?)\b/i
// Statements with legal weight. Also only the user's.
const LEGAL =
  /\b(non[- ]?compete|restrictive covenant|security clearance|export control\w*|sanction(s|ed)?|government official|foreign (military|government)|military|intelligence agency|family|politically exposed|conflicts? of interest|relatives?|related to (any(one)?|an?|someone)|legal (proceedings?|action)|lawsuit|litigation|terminated|dismissed|fired|bankrupt\w*)\b/i
const CONSENT =
  /\b(i|you) (have read|hereby|agree|consent|acknowledge|certify|confirm|accept|understand|authori[sz]e|declare)\b|\b(do|by) (you )?(agree|consent|checking|ticking|clicking|submitting|typing|signing)\b|\b(privacy (policy|notice|statement)|terms (and|&|of)|nda|non[- ]disclosure|arbitration|signature|true and (complete|correct|accurate)|(text|sms|whatsapp) (messages?|updates)|sms|background (check|investigation|verification)|drug test|gdpr|data (processing|retention)|consent)\b/i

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
  { key: 'fullName', whole: /(your |full |legal |candidate |full legal |legal full )*name( as per .*)?/ },
  { key: 'email', whole: /((please )?(enter|provide|share|add|type) )?(your |personal |primary |preferred |best |active |valid |candidate |applicant |confirm |contact )*e ?mail( address| id)*( here| for (further |all |official )?(communication|correspondence|contact|updates))?/ },
  { key: 'phone', whole: /(your |mobile |phone |contact |telephone |cell |whatsapp )*(phone|mobile|number|telephone|cell)( number| no)?/ },
  { key: 'linkedin', whole: /(your |please (provide|share) your )?linke?d ?in( profile)?( url| link)?( profile)?/, part: /^(please )?(share|provide|add|enter|paste) .*\blinke?d ?in (profile|url|link)\b/ },
  { key: 'github', whole: /(your |please (provide|share) your )?git ?hub( git ?lab)?( profile)?( url| link)?/, part: /^(please )?(share|provide|add|enter|paste) .*\bgit ?hub (profile|url|link)\b/ },
  { key: 'portfolio', whole: /(your )?(personal )?(portfolio|website|site)( website| url| link| or website)*/ },
  { key: 'city', whole: /(your |current |present )*(location|city)( city| and country| city country| city state| city state country)?/, part: /^(where|in which city|what city|which city) (are|do) you (currently |presently )?(based|located|living|live|reside|residing)|^(what is|which is|which|please share|please mention) (your|is your) (current |present )?(location|city)|^what city and state|^which city/ },
  { key: 'state', whole: /(your |current )*(state|province|state province|state region)( of residence)?/, part: /^(what|which|in which) state (do|are) you (currently )?(live|living|reside|residing|based|located)/ },
  { key: 'address', whole: /(what is )?(your |current |full |street |mailing |home |postal |residential )*address( line 1)?/ },
  { key: 'postalCode', whole: /(what is )?(your |current )*(postal|zip|pin|postal zip|zip postal) ?codes?/ },
  { key: 'heardFrom', part: /^(please (tell|let) us know )?(how|where) did you (first )?(hear|learn|find out|come across|find)\b/, check: 'Check it is true for this job' },
  { key: 'country', whole: /(your |current )*country( of residence)?/ },
  { key: 'college', whole: /(your |current )*(school|university|college|institution|institute|college name|university name|school name|college university|university college)( name)?/, part: /^(which|what|name of (the |your )?|what is (the name of )?your )\s*(college|university|school|institution|institute)\b/ },
  { key: 'degree', whole: /((what is )?(the |your )?highest )?(your )?(degree|qualification|level of education|education level|education)( (you have )?(obtained|completed|attained|achieved|earned|received))?/ },
  { key: 'fieldOfStudy', whole: /(your )?(field of study|discipline|major|specialization|specialisation|branch|area of study)/ },
  { key: 'gradYear', whole: /(what is )?(the |your )*(year of (passing|passing out|graduation)|(expected )?graduation year|passing year|passout year|year you graduated|graduation date|year of completion|graduating year|batch|passout batch|graduation batch)/, part: /^(when|what year|in (which|what) year) (did|will|do|are) you (graduat\w+|expect\w* to graduate|complet\w+ your)/ },
  { key: 'cgpa', whole: /(your |current |overall )*(c?gpa)( score)?/ },
  { key: 'currentCompany', whole: /(your |name of your )*(current|most recent|current or most recent|current previous) (company|employer|organi[sz]ation)( name)?|what is the name of your current employer/ },
  { key: 'currentTitle', whole: /(what is )?(your )?(current|most recent|present) (job )?(title|role|designation|position)/ },
  { key: 'noticePeriod', part: /\bnotice period\b|^(when|what) (can|could|are|is|would) (you|your|the)( be able to| available to)? ?(earliest )?(start|join|starting|joining|possible start)|^(what is )?(your |the )?(earliest|available|possible)( possible| available)? (start|joining)( date)?|^(date )?available to (start|join)|^date available|^when (can|could|would) you (be able to |be available to )?(start|join)|^how (soon|quickly) (can|could|would) you (be able to )?(join|start)\b/, check: 'Check the notice period fits this form' },
  { key: 'expectedPay', part: /\b(expected|desired|target|ectc)\b.*\b(salary|compensation|ctc|pay|remuneration)\b|\b(salary|compensation|pay|ctc) expectations?\b|^(your )?ectc\b/, check: 'Check the amount, currency and period' },
  { key: 'currentPay', part: /\b(current|present|last drawn)\b.*\b(salary|compensation|ctc|pay|remuneration)\b|^(your )?cctc\b/, check: 'Check the amount, currency and period' },
  { key: 'yearsExperience', whole: /(what is )?(the |your )*total (years|number of years)( of)?( work| professional| relevant)? experience( in years)?|total( work)? experience( in years)?|experience in years|how many (total )?years of (total |work |professional )*experience do you have( in total)?/, check: 'Check the years' },
  { key: 'relocate', part: /\b(willing|open|able|ready)\b.*\brelocat/, check: 'Check the place this job is in' },
]
export const NAMES: Record<DetailKey | 'fullName', string> = {
  firstName: 'first name', lastName: 'last name', fullName: 'name', preferredName: 'preferred name',
  email: 'email', phone: 'phone', city: 'city', country: 'country', linkedin: 'LinkedIn link',
  github: 'GitHub link', portfolio: 'portfolio link', college: 'college', degree: 'degree',
  fieldOfStudy: 'field of study', gradYear: 'graduation year', cgpa: 'CGPA', currentCompany: 'current company',
  currentTitle: 'current job title', yearsExperience: 'years of experience', noticePeriod: 'notice period',
  currentPay: 'current pay', expectedPay: 'expected pay', workCountries: 'countries you can work in',
  relocate: 'answer about moving', skills: 'skills', state: 'state', address: 'address', postalCode: 'PIN code',
  heardFrom: 'place where you find jobs', eduStart: 'month your course started', eduEnd: 'month your course ends',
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
function workPermission(label: string, details: Details, jobCountry = ''): Answer | null {
  const sponsor = /\bsponsor/i.test(label)
  const allowed = /\b(authori[sz](ed|ation)|eligible|right|permitted|permission|legally|work permit)\b/i.test(label) && /\bwork/i.test(label)
  if (!sponsor && !allowed) return null
  const named = COUNTRIES.filter(([, re]) => re.test(label)).map(([c]) => c)
  // "The country of this role" and the like: only when JobScoop knows the job's one country, and
  // the question names no other place, visa or union of its own.
  const fromJob = !named.length && !!jobCountry && !/\b(EU|EEA|europe\w*|EMEA|H-?1B|OPT|CPT|TN|F-?1|green card|schengen|resid\w+)\b/i.test(label)
  if (fromJob) named.push(jobCountry.toLowerCase())
  if (named.length !== 1) return { do: 'leave', note: 'About work permission: please answer it yourself' }
  if (!details.workCountries) return { do: 'leave', note: `Add your ${NAMES.workCountries} in Settings` }
  const mine = details.workCountries.toLowerCase().split(/[,;]/).map((c) => c.trim()).map((c) => ALIASES[c] ?? c)
  const can = mine.includes(named[0])
  // "Can you work in India without sponsorship?" asks about permission, not about needing a visa.
  const asksPermission = !sponsor || (allowed && /\bwithout\b/i.test(label))
  if (allowed && sponsor && !asksPermission) return { do: 'leave', note: 'Asks two things at once: please answer it yourself' }
  return { do: 'fill', value: can === asksPermission ? 'Yes' : 'No', sure: false, once: fromJob, note: fromJob ? `This job is in ${jobCountry}: from “${NAMES.workCountries}” in Settings` : `From “${NAMES.workCountries}” in Settings` }
}

const list = (s: string): string[] => s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean)
const PICKED = ['select', 'radio', 'yesno', 'combo'] as const
const isPicked = (q: Question): boolean => (PICKED as readonly string[]).includes(q.kind)

/** "Do you have 3+ years of experience?" and "Have you used Python?": the true answer, or none.
 *  Never yes because the job wants it: a skill or number the user did not give is left to them. */
function experience(q: Question, details: Details): Answer | null {
  const text = q.label
  if (!/^(do|have|are) you\b/i.test(text) || !/\b(experience|experienced|worked (with|on|in)|used|familiar|proficient|proficiency|knowledge|hands[- ]on|comfortable (with|using|coding))\b/i.test(text)) return null
  const mine = { do: 'leave', note: 'About your experience: answer what is true for you' } as const
  if (!isPicked(q)) return mine
  const years = /(\d{1,2})(\s*(?:-|–|to)\s*\d{1,2})?\s*\+?\s*(?:or more |plus )?(?:years?|yrs?)\b/i.exec(text)
  if (years) {
    const total = details.yearsExperience.trim()
    if (years[2] || !/^\d+(\.\d+)?$/.test(total)) return mine
    // With fewer years in all, there cannot be more in one skill.
    if (Number(total) < Number(years[1])) return { do: 'fill', value: 'No', sure: false, note: `You have ${total} years in all (Settings)` }
    const general = /^(do|have) you (have )?(at least |a minimum of |minimum |over |more than )?\d{1,2}\s*\+?\s*(or more |plus )?(years?|yrs?)( of)?( total| full[- ]time| professional| work| relevant)* experience\s*\??$/i.test(text)
    const more = /\b(over|more than)\b/i.test(text)
    if (!general || (more && Number(total) === Number(years[1]))) return mine
    return { do: 'fill', value: 'Yes', sure: false, note: `You have ${total} years in all (Settings)` }
  }
  if (/\b(professional\w*|production|commercial\w*|enterprise|industry|expert|advanced|strong|extensive|leading|managing|at scale)\b/i.test(text)) return mine
  const subject = /\b(?:experience (?:with|in|using)|worked (?:with|on|in)|used|familiar with|proficien(?:t|cy) (?:with|in)|knowledge of|comfortable (?:with|using|coding in))\s+(.+?)\s*\??$/i.exec(text)?.[1]
  if (!subject) return mine
  const have = new Set(list(details.skills).map(exactKey))
  const asked = subject.split(/\s*(?:,|\/|&|\band\b|\bor\b)\s*/i).map(exactKey).filter(Boolean)
  // Every one of them, so "Python and Kafka" is not a yes for Python alone.
  if (!asked.length || !asked.every((a) => have.has(a))) return mine
  return { do: 'fill', value: 'Yes', sure: false, note: 'It is in your skills (Settings)' }
}

/** "Are you based in Hyderabad?": yes when the user's own city or country is named. */
function livesIn(q: Question, details: Details): Answer | null {
  const place = /^(?:are|do) you (?:currently |presently )?(?:based|located|living|residing|live|reside) in ([^?]+?)\s*\??$/i.exec(q.label)?.[1]
  if (!place) return null
  const mine: Answer = { do: 'leave', note: 'About where you live: please answer this one' }
  if (!isPicked(q)) return mine
  const same = (a: string, b: string): boolean => !!a && !!b && (CITY[questionKey(a)] ?? questionKey(a)) === (CITY[questionKey(b)] ?? questionKey(b))
  if (same(place, details.city) || same(place, details.country)) return { do: 'fill', value: 'Yes', sure: false, note: 'From your city and country in Settings' }
  const named = COUNTRIES.filter(([, re]) => re.test(place)).map(([c]) => c)
  const home = details.country.toLowerCase()
  if (home && named.length === 1 && named[0] !== (ALIASES[home] ?? home) && questionKey(place).split(' ').length <= 3) return { do: 'fill', value: 'No', sure: false, note: 'From your country in Settings' }
  return mine
}
const CITY: Record<string, string> = { bangalore: 'bengaluru', gurgaon: 'gurugram', bombay: 'mumbai', madras: 'chennai', calcutta: 'kolkata', 'new delhi': 'delhi' }

/** Other true names for the same thing, for forms with a fixed list. */
function alsoCalled(key: DetailKey | 'fullName', value: string): string[] {
  const v = questionKey(value)
  if (key === 'degree') {
    if (/^(b ?tech|b ?e|b ?sc|b ?a|b ?com|bca|bba|bachelor)/.test(v)) return ["Bachelor's Degree", "Bachelor's", 'Bachelor', 'Bachelors', 'Bachelor Degree', 'Bachelors Degree', 'Undergraduate Degree', ...(/^b ?tech/.test(v) ? ['Bachelor of Technology', 'B.Tech'] : /^b ?e\b/.test(v) ? ['Bachelor of Engineering', 'B.E'] : [])]
    if (/^(m ?tech|m ?e|m ?sc|m ?a|mca|mba|master)/.test(v)) return ["Master's Degree", "Master's", 'Master', 'Masters', 'Master Degree', 'Masters Degree', ...(/^m ?tech/.test(v) ? ['Master of Technology'] : [])]
  }
  if (key === 'noticePeriod' && /^(immediate(ly)?|0 days|none|no notice)/.test(v)) return ['Immediate', 'Immediately', 'Immediate joiner', '0 days', 'Less than 15 days', '15 days or less', '0-15 days', 'Less than 30 days', '0-30 days']
  if (key === 'noticePeriod' && /^\d+ days$/.test(v)) return v === '30 days' ? ['1 month', 'One month'] : v === '60 days' ? ['2 months', 'Two months'] : v === '90 days' ? ['3 months', 'Three months'] : []
  if (key === 'city' && CITY[v]) return [CITY[v]]
  if (key === 'city') return Object.entries(CITY).filter(([, now]) => now === v).map(([old]) => old)
  return []
}

const HEARD = /^(how|where) did you (first )?(hear|learn|find)/
/** A saved answer that may be about another company: it, or its question, points at one. */
export function namesCompany(a: SavedAnswers[string], now = ''): boolean {
  const both = questionKey(`${a.question} ${a.answer}`)
  if (HEARD.test(questionKey(a.question)) && !(a.company && ` ${questionKey(a.answer)} `.includes(` ${questionKey(a.company)} `))) return false
  if (a.company === undefined) return true // saved before we kept track
  for (const c of [a.company, now]) if (c && ` ${both} `.includes(` ${questionKey(c)} `)) return true
  return /\b(us|our|we|here|this (role|job|position|company|team|location|office|opportunity)|you are applying|applied)\b/.test(both) ||
    /\b(inc|ltd|llc|pvt|corp|gmbh|technologies|labs)\b/.test(both) || a.answer.length > 200
}

const wholeMatch = (re: RegExp, s: string): boolean => new RegExp(`^(?:${re.source})$`).test(s)
const LETTER = /^(your |upload |attach |add )*(cover|motivation) ?letter\b/

const ONLY_MINE = /\b(dob|age|pan(?! india)|obc|ews|sc ?\/ ?st|social category)\b|^category$|^(title \(mr|salutation|prefix$|mr\.? ?\/ ?(mrs|ms))/i
const TELLING = /\b(non[- ]?binary|transgender|obc|hispanic|latino|veteran|disabilit\w+|heterosexual|(prefer|choose|wish) not to (say|answer|disclose|self[- ]?identify)|decline to (say|answer|self[- ]?identify|state))\b/i
/** About the person themself, by its words or by what the list offers ("Male", "Female"). */
export function isPersonal(q: Question): boolean {
  const label = q.kind === 'tick' ? `${q.label} ${q.options.join(' ')}` : q.label
  if (PERSONAL.test(label) || ONLY_MINE.test(clean(label))) return true
  const all = q.options.map(questionKey)
  return q.options.some((o) => TELLING.test(o)) || (['male', 'man'].some((w) => all.includes(w)) && ['female', 'woman'].some((w) => all.includes(w)))
}

/** The user's saved answer to exactly this question. */
const savedFor = (saved: SavedAnswers, label: string): SavedAnswers[string] | undefined =>
  Object.values(saved).find((a) => exactKey(a.question) === exactKey(label))

export function answerFor(q: Question, store: Pick<Store, 'details' | 'answers' | 'approved' | 'company' | 'jobCountry'>, has: { resume: boolean; letter?: boolean }): Answer {
  const { details } = store
  const text = `${q.label} ${q.kind === 'tick' ? q.options.join(' ') : ''}`
  if (isPersonal(q)) return { do: 'yours', note: 'Personal question: only you should answer this' }
  if (LEGAL.test(text)) return { do: 'yours', note: 'Legal question: only you should answer this' }
  if (CONSENT.test(text) || q.kind === 'tick') return { do: 'yours', note: 'Agreement: read it and decide yourself' }
  const key = questionKey(q.label)
  if (LETTER.test(key) && (q.kind === 'file' || q.kind === 'long')) return has.letter ? { do: 'letter' } : { do: 'leave', note: 'Add a letter yourself if you want to' }
  if (q.kind === 'file') {
    if (!/\b(resume|résumé|cv|curriculum)\b/i.test(q.label)) return { do: 'leave', note: 'Attach this yourself if you want to' }
    return has.resume ? { do: 'resume' } : { do: 'leave', note: 'Add your resume in Settings' }
  }
  if (q.kind === 'other') return { do: 'leave', note: 'Choose this one on the page' }
  if (q.kind === 'checks') return { do: 'leave', note: 'Tick the ones that are true for you' }
  const approved = store.approved?.[exactKey(q.label)]
  if (approved) return { do: 'fill', value: approved, sure: true, mine: true, note: 'You approved this answer for this job' }
  const mine = savedFor(store.answers, q.label)
  const work = workPermission(q.label, details, store.jobCountry)
  if (mine) {
    // "May you work in the country of this job?" has another answer in another country.
    const oneCountry = COUNTRIES.filter(([, re]) => re.test(q.label)).length === 1
    if (work && !oneCountry) return { do: 'fill', value: mine.answer, sure: false, mine: true, once: true, note: 'Your saved answer: check it is true for this job’s country' }
    const check = !mine.always && namesCompany(mine, store.company)
    return { do: 'fill', value: mine.answer, sure: !check, mine: true, once: check, note: check ? 'Your saved answer: check it fits this company' : 'Your saved answer' }
  }
  const edu = educationDate(q, details)
  if (edu) return 'missing' in edu ? { do: 'leave', note: `Add the ${NAMES[edu.missing]} in Settings` } : { do: 'fill', value: edu.value, also: edu.also, sure: true, note: '', fix: true }
  const known = work ?? experience(q, details) ?? livesIn(q, details)
  if (known) return known
  for (const rule of RULES) {
    const whole = !!rule.whole && wholeMatch(rule.whole, key)
    if (!whole && !rule.part?.test(key)) continue
    const value = rule.key === 'fullName' ? `${details.firstName} ${details.lastName}`.trim()
      // Settings ask for a preferred name "only if it differs", so none means the first name.
      : rule.key === 'preferredName' ? details.preferredName || details.firstName
        : rule.key === 'city' && /\bstate\b/.test(key) ? (details.city && details.state ? `${details.city}, ${details.state}` : '')
          : details[rule.key]
    if (!value) return { do: 'leave', note: `Add your ${NAMES[rule.key]} in Settings` }
    const sure = whole && !rule.check
    return { do: 'fill', value, sure, note: sure ? '' : (rule.check ?? 'Check this answers the question'), also: alsoCalled(rule.key, value) }
  }
  return { do: 'leave', note: q.required ? 'Please answer this one' : '' }
}

/** Never offered for saving: personal, legal, files and lists of tick boxes. */
export const maySave = (q: Question): boolean =>
  !['file', 'tick', 'checks', 'other'].includes(q.kind) && !!q.label && !isPersonal(q) && ![LEGAL, CONSENT].some((re) => re.test(q.label))

const ASKS_WORDS = /^(why|describe|tell us|explain|share|briefly|summari[sz]e|walk us|give (us )?an example|in (a few|\d+|one|two|three)\b|how (would|do|have) you|what (interests|excites|motivates|makes|attracts|drives|are you most|is (the|your) (most|biggest|proudest|favou?rite))|(the |a )?(most|project|something|anything))\b/i
const NOT_WORDS = /\b(salary|ctc|compensation|pay|notice period|hear about|heard about|links?|url)\b/i
/** A question that wants sentences, which the user can write or draft in the web app. */
export const isWritten = (q: Question): boolean =>
  maySave(q) && !LETTER.test(questionKey(q.label)) && !NOT_WORDS.test(q.label) && (q.kind === 'long' || (q.kind === 'text' && ASKS_WORDS.test(q.label)))

/** Which option says `value`; -1 when none or more than one could. */
/** Short forms some place lists use for a country (Lever writes "Hyderabad, Telangana, IND"). */
const CODES: Record<string, string[]> = {
  india: ['ind'], 'united states': ['usa', 'us'], usa: ['united states', 'us'], 'united kingdom': ['gbr', 'uk'],
  uk: ['united kingdom', 'gbr'], canada: ['can'], germany: ['deu'], singapore: ['sgp'], australia: ['aus'],
  ireland: ['irl'], netherlands: ['nld'], 'united arab emirates': ['are', 'uae'],
}

export function pickOption(options: string[], value: string, near = ''): number {
  const want = exactKey(value)
  if (!want) return -1
  const keys = options.map(exactKey)
  const only = (test: (k: string) => boolean): number => {
    const hits = keys.flatMap((k, i) => (test(k) ? [i] : []))
    return hits.length === 1 ? hits[0] : -1
  }
  if (keys.includes(want)) return only((k) => k === want)
  const place = questionKey(near)
  if (place) {
    const names = [place, ...(CODES[place] ?? [])]
    const inCountry = keys.findIndex((k) => k.startsWith(`${want} `) && names.some((n) => k.endsWith(` ${n}`)))
    if (inCountry >= 0) return inCountry
  }
  return only((k) => k.startsWith(`${want} `))
}
