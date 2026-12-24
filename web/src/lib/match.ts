// Match jobs to the profile in the browser (PRD 6.6). Same rules as pipeline/match.py;
// pipeline/tests/fixtures/match_cases.json keeps the two in step. Adds learning (learn.ts).
import type { CompanyInfo, Feed, Job } from '../types'
import { shownTime } from './fresh'
import { isFresher, lakh, parsePay, type Profile } from './profile'
import { hasPhrase, norm, remember, RULES, type Rules } from './rules'

export interface Match {
  ok: boolean
  score: number
  whyNot: string | null
  reasons: string[]
  gaps: string[]
  /** Filtered out by one small thing: worth a look. Says which. */
  near?: string
}

const SENIOR_LEVELS = new Set(['senior', 'staff', 'director'])
const SENIOR_NUMERAL = /\b(iii|iv|v|vi)\s*$|\b(iii|iv)\b|\bsnr\b|\bl[4-7]\b|\b(engineer|developer|sdet|sde|sre)\s*-?\s*[3-6]\b/i
const MID_NUMERAL = /\bii\b|\b(engineer|developer|sdet|sde|sre)\s*-?\s*2\b|\b2\s*$/i
const TITLE_END = /,|\s[-–—|]\s|\(/
const OTHER_ROLE = 'not one of your roles'
const MID_LEVEL = 'level II, usually 2+ years'
const SEASONED = 'the post asks for an experienced person'
const MANAGER = /\b(manager|mgr|head|lead)\b/i
const MANAGES = 'a manager or lead title, which often needs experience'
const US_PLACE = /\b(usa|united states|us)\b|,\s*[a-z]{2}\s*,\s*usa/i
const INDIA =
  /\b(india|bengaluru|bangalore|hyderabad|mumbai|pune|gurugram|gurgaon|delhi|noida|chennai|kolkata|ahmedabad|jaipur|kochi|coimbatore|indore|chandigarh)\b/i
const CITY_ALIASES: Record<string, string> = { bengaluru: 'bangalore', bangalore: 'bengaluru', gurugram: 'gurgaon', gurgaon: 'gurugram', mumbai: 'bombay' }
const PUSH_FAMOUS = /big|famous|faang|maang|hyped|viral|well[- ]known|large/i
const GENERIC = new Set(['engineer', 'engineering', 'developer', 'role', 'roles', 'senior', 'junior', 'the'])

// ---------- roles ----------

export const roleKeys = remember((phrase: string): string[] => {
  const text = norm(phrase)
  const role = RULES.roles.find((r) => r.triggers.some((t) => hasPhrase(text, t)))
  return role ? [role.key, ...role.also] : []
})

/** Role keys a title is. A title whose first match is an exclusive role is only that role.
 *  After the role, a team name does not count: "Data Engineer, Marketing" is a data engineer. */
export const titleKeys = remember((title: string): string[] => {
  const t = norm(title)
  let hits = RULES.roles.filter((r) => r.title.test(t))
  if (hits[0]?.team) {
    const head = norm(title.split(TITLE_END)[0])
    if (RULES.roles.some((r) => !r.exclusive && r.title.test(head))) hits = hits.filter((r) => !r.team || r.title.test(head))
  }
  if (hits.length && hits[0].exclusive) return [hits[0].key]
  return hits.filter((r) => !r.exclusive).map((r) => r.key)
})

export function titleMatches(title: string, phrase: string): boolean {
  const keys = roleKeys(phrase)
  if (keys.length) {
    const have = titleKeys(title)
    return keys.some((k) => have.includes(k))
  }
  const core = norm(phrase)
    .split(' ')
    .filter((w) => !GENERIC.has(w))
  return core.length > 0 && core.every((w) => hasPhrase(title, w))
}

type Tier = 'primary' | 'also_fine' | 'fresher_only'

export function roleFit(title: string, p: Profile): [Tier | null, string | null] {
  const tiers: [Tier, string[]][] = [
    ['primary', p.roles.primary],
    ['also_fine', p.roles.also_fine],
    ['fresher_only', p.roles.only_if_fresher_friendly],
  ]
  for (const [tier, phrases] of tiers) {
    for (const phrase of phrases) if (titleMatches(title, phrase)) return [tier, phrase]
  }
  return [null, null]
}

// ---------- small facts ----------

export function fresherFriendly(job: Job): boolean {
  if (job.exp_min === 0 || job.type === 'new_grad' || job.type === 'internship' || job.level === 'intern') return true
  // "Associate" in a title says little when the post itself asks for years, or it is a manager.
  return job.level === 'entry' && job.exp_min === undefined && !MANAGER.test(job.title)
}

export function inIndia(job: Job): boolean {
  return job.remote_scope === 'india' || job.locations.some((l) => INDIA.test(l))
}

function placeMatches(location: string, place: string): boolean {
  if (hasPhrase(location, place)) return true
  const alias = CITY_ALIASES[norm(place)]
  return !!alias && hasPhrase(location, alias)
}

/** Top of the stated pay range, yearly, in INR; null when not stated. */
export function salaryInr(job: Job, rules: Rules = RULES): number | null {
  const s = job.salary
  if (!s) return null
  const top = s.max ?? s.min
  if (!top) return s.text ? parsePay(s.text) : null
  const rate = rules.fxToInr[(s.currency ?? 'INR').toUpperCase()]
  if (rate === undefined) return null
  const interval = (s.interval ?? 'year').toLowerCase()
  const per = interval.includes('month') ? 12 : interval.includes('hour') ? 2080 : 1
  return top * rate * per
}

function dealbreakerHit(title: string, keywords: string[], rules: Rules): string | null {
  const t = norm(title)
  for (const kw of keywords) {
    const exp = rules.dealbreakers.filter((d) => d.triggers.some((x) => norm(kw).includes(x)))
    if (exp.some((d) => d.title.test(t))) return kw
    if (!exp.length && kw.split(/\s+/).length <= 4 && hasPhrase(t, kw)) return kw
  }
  return null
}

export function wantsServiceOut(p: Profile, rules: Rules = RULES): boolean {
  return p.company_preferences.product_only || p.dealbreakers.company_type.some((t) => rules.serviceTypes.has(norm(t).replace(/ /g, '_')))
}

/** The same profile with service companies welcome. */
export function withServiceFirms(p: Profile, rules: Rules = RULES): Profile {
  return {
    ...p,
    company_preferences: { ...p.company_preferences, product_only: false },
    dealbreakers: { ...p.dealbreakers, company_type: p.dealbreakers.company_type.filter((t) => !rules.serviceTypes.has(norm(t).replace(/ /g, '_'))) },
  }
}

/** The job's remote scope; when unstated, a hint from the title (a region) or where the company is. */
export function remoteScope(job: Job, company: CompanyInfo | undefined, rules: Rules = RULES): string {
  if (job.remote_scope !== 'unknown') return job.remote_scope
  const region = rules.remoteRegions.exec([job.title, ...job.locations].join(' '))
  if (region) return `region:${region[1].toLowerCase()}`
  const where = company?.location ?? ''
  if (INDIA.test(where)) return 'india_based'
  if (US_PLACE.test(where)) return 'us_based'
  return 'unknown'
}

// ---------- hard filters ----------

function locationBlock(job: Job, company: CompanyInfo | undefined, p: Profile, gaps: string[]): string | null {
  if (job.remote === 'remote') {
    const scope = remoteScope(job, company)
    if (scope === 'india_based') {
      gaps.push('remote; company is in India, so India likely works')
      return null
    }
    if (scope.startsWith('region:')) return `remote, ${scope.split(':')[1]} only`
    if (scope === 'us_based') {
      gaps.push('remote, from where not stated; company is US-based')
      return null
    }
    if (p.remote.reject.includes(scope)) return `remote, ${scope.replace('_', ' ')}`
    if (p.remote.accept.length && !p.remote.accept.includes(scope)) {
      if (scope !== 'unknown') return `remote, ${scope.replace('_', ' ')}`
      gaps.push('remote, but from where is not stated')
    }
    return null
  }
  const places = p.locations.preferred.filter((x) => norm(x) !== 'remote')
  const willMove = p.locations.open_to_relocate === true || (Array.isArray(p.locations.open_to_relocate) && p.locations.open_to_relocate.length > 0)
  if (!places.length) return p.locations.preferred.length && !willMove ? 'an office job, and you want remote' : null
  if (!job.locations.length) {
    gaps.push('location not stated')
    return null
  }
  if (job.locations.some((l) => places.some((pl) => placeMatches(l, pl)))) return null
  const reloc = p.locations.open_to_relocate
  const canMove = (where: string) => (norm(where) === 'india' ? inIndia(job) : job.locations.some((l) => placeMatches(l, where)))
  const mayMove = reloc === true || (Array.isArray(reloc) && reloc.some(canMove))
  if (!mayMove) return `not in your locations (${job.locations[0]})`
  const need = parsePay(p.locations.relocate_if_pay_at_least)
  const pay = salaryInr(job)
  if (need && pay !== null && pay < need) return `outside your cities and pays under ${lakh(need)}`
  if (need && pay === null) gaps.push(`outside your cities; you'd move for ${lakh(need)}+, pay not stated`)
  return null
}

export function hardFilter(job: Job, company: CompanyInfo | undefined, p: Profile, rules: Rules = RULES): [string | null, string[]] {
  const gaps: string[] = []
  const title = job.title
  const wanted = new Set(p.types_wanted)
  if (wanted.size && !wanted.has(job.type) && job.type !== 'unknown') return [`not a type you want (${job.type})`, gaps]
  const hit = dealbreakerHit(title, p.dealbreakers.role_keywords, rules)
  if (hit) return [`role you skip (${hit})`, gaps]
  if (company?.type === 'service' && wantsServiceOut(p, rules)) return ['service company', gaps]
  const exp = job.exp_min
  if (isFresher(p)) {
    if (job.level && SENIOR_LEVELS.has(job.level)) return [`${job.level} level`, gaps]
    if (SENIOR_NUMERAL.test(title)) return ['senior level (III or above)', gaps]
    if (MID_NUMERAL.test(title)) gaps.push(MID_LEVEL)
    if (exp !== undefined && exp >= 3) return [`asks ${exp}+ years`, gaps]
    if (job.seasoned && exp === undefined) gaps.push(SEASONED)
    if (MANAGER.test(title) && exp === undefined && !fresherFriendly(job) && !MANAGER.test(roleFit(title, p)[1] ?? '')) gaps.push(MANAGES)
  }
  if (job.mba && p.degree && !/mba/i.test(p.degree)) return ['asks for an MBA', gaps]
  const [tier] = roleFit(title, p)
  if (tier === null && p.roles.primary.length + p.roles.also_fine.length > 0) return [OTHER_ROLE, gaps]
  if (tier === null || tier === 'fresher_only') {
    if (p.dealbreakers.experience_required_for.some((r) => titleMatches(title, r))) {
      if (exp !== undefined && exp >= 1) return [`asks ${exp}+ years for a role you take only as a fresher`, gaps]
      if (exp === undefined && !fresherFriendly(job)) gaps.push('check the years it asks for')
    }
  }
  if (tier === 'fresher_only' && !fresherFriendly(job)) return ["only if fresher-friendly, and this one doesn't say so", gaps]
  const why = locationBlock(job, company, p, gaps)
  if (why) return [why, gaps]
  const pay = salaryInr(job, rules)
  const floor = parsePay(p.pay_floor)
  if (pay !== null && floor && pay < floor) return [`pay under your floor (${lakh(pay)})`, gaps]
  return [null, gaps]
}

// ---------- score ----------

export const canonSkill = remember((name: string): string => {
  const low = norm(name).replace(' basics', '').trim()
  if (RULES.skillAliases[low]) return RULES.skillAliases[low]
  return Object.keys(RULES.skills).find((c) => norm(c) === low) ?? name.trim()
})

/** The tools a title names ("PHP Developer"), fields such as "Machine learning" aside. */
const toolsIn = remember((title: string): string[] =>
  Object.entries(RULES.skills)
    .filter(([name, pattern]) => !RULES.broadSkills.has(name) && pattern.test(title))
    .map(([name]) => name),
)

function skillPart(job: Job, p: Profile): [number, string[], string[]] {
  const mine = new Set(p.skills.map((s) => canonSkill(s)))
  // A skill the rules don't know counts when the title itself names it.
  const inTitle = [...mine].filter((s) => !RULES.skills[s] && hasPhrase(job.title, s))
  const theirs = [...new Set([...(job.skills ?? []), ...inTitle])]
  if (!theirs.length) return [10, [], []]
  const hit = theirs.filter((s) => mine.has(s))
  const missing = theirs.filter((s) => !mine.has(s))
  return [
    Math.round(25 * Math.min(1, hit.length / 3)),
    hit.length ? [`matches ${hit.slice(0, 3).join(', ')}`] : [],
    missing.length ? [`gap: ${missing.slice(0, 3).join(', ')}`] : [],
  ]
}

/** A title built around tools you don't list ("PHP Developer") is a poor fit however common
 *  the role: -15, unless it names one of yours too. */
function stackPart(job: Job, p: Profile, gaps: string[]): number {
  if (!p.skills.length) return 0
  const named = toolsIn(job.title)
  if (!named.length || p.skills.some((s) => named.includes(canonSkill(s)))) return 0
  gaps.push(`built around ${named.slice(0, 2).join(', ')}`)
  return -15
}

function levelPart(job: Job, p: Profile, reasons: string[], gaps: string[]): number {
  if (!isFresher(p)) return 7
  if (fresherFriendly(job)) {
    const said = job.level !== 'entry' || job.exp_min === 0 || job.type === 'new_grad'
    reasons.push(said ? 'fresher friendly' : 'junior title')
    return said ? 10 : 8
  }
  if (job.exp_min === undefined) return [MID_LEVEL, SEASONED, MANAGES].some((g) => gaps.includes(g)) ? -8 : 5
  gaps.push(`asks ${job.exp_min}+ years`)
  return job.exp_min === 1 ? 7 : 2
}

function placePart(job: Job, company: CompanyInfo | undefined, p: Profile, reasons: string[]): number {
  if (job.remote === 'remote') {
    const scope = remoteScope(job, company)
    const i = p.remote.prefer.indexOf(scope)
    if (i >= 0) {
      reasons.push(scope === 'global' ? 'remote, worldwide' : `remote, ${scope}`)
      return 10 - i
    }
    return ({ india_based: 7, unknown: 4, us_based: 2 } as Record<string, number>)[scope] ?? 5
  }
  const places = p.locations.preferred.filter((x) => norm(x) !== 'remote')
  for (const l of job.locations) {
    const place = places.find((pl) => placeMatches(l, pl))
    if (place) {
      reasons.push(`in ${place}`)
      return 8
    }
  }
  return 4
}

export function wantedDomains(p: Profile, rules: Rules = RULES): string[] {
  const out: string[] = []
  for (const phrase of p.company_preferences.best_fit_domains) {
    for (const [key, d] of Object.entries(rules.domains)) {
      if (d.triggers.some((t) => hasPhrase(phrase, t)) && !out.includes(key)) out.push(key)
    }
  }
  return out
}

function domainPart(job: Job, company: CompanyInfo | undefined, p: Profile, reasons: string[]): number {
  const have = new Set([...(job.domains ?? []), ...(company?.domains ?? [])])
  const hit = wantedDomains(p).find((k) => have.has(k))
  if (!hit) return 0
  reasons.push(RULES.domains[hit].label)
  return 10
}

function freshPart(job: Job, now: Date, reasons: string[]): number {
  const t = shownTime(job)
  if (!t) return 0
  const hours = (now.getTime() - t.getTime()) / 3_600_000
  if (hours < 6) {
    reasons.push(`posted ${Math.max(1, Math.floor(hours))}h ago`)
    return 5
  }
  return hours < 24 ? 4 : hours < 48 ? 2 : 0
}

const STAGE_GROUPS: Record<string, string[]> = { early: ['pre_seed', 'seed', 'series_a'], growth: ['series_b', 'series_c'] }

export function stageOk(stage: string | undefined, wanted: string[]): boolean {
  if (!stage || !wanted.length) return false
  const want = new Set(wanted.map((w) => norm(w).replace(/ /g, '_')))
  const s = norm(stage).replace(/ /g, '_')
  return want.has(s) || (STAGE_GROUPS[s] ?? []).some((x) => want.has(x))
}

function companyPart(job: Job, company: CompanyInfo | undefined, p: Profile, reasons: string[]): number {
  const prefs = p.company_preferences
  let points = 0
  if (company && stageOk(company.stage, prefs.stage_preference)) {
    points += 3
    reasons.push(`${company.stage!.toLowerCase()} stage`)
  }
  if (company?.type === 'product') points += 1
  if (job.verified) points += 1
  if (company?.famous && prefs.push_down.some((x) => PUSH_FAMOUS.test(x))) points -= 8
  const watch = new Set(p.watchlist.map((w) => norm(w.name)))
  if (company && watch.has(norm(company.name))) {
    points += 5
    reasons.push('on your watchlist')
  }
  return points
}

type StartupFacts = { id: string; company_id?: string; stage?: string; team_size?: number; location?: string; batch?: string }

/** Fill in what the feed does not know about a company from the startups list: its stage,
 *  team size, home and Y Combinator batch. What the feed says is never replaced. */
export function addStartupFacts(companies: Feed['companies'], startups: StartupFacts[]): Feed['companies'] {
  const out = { ...companies }
  for (const s of startups) {
    const c = out[s.company_id ?? s.id]
    if (!c) continue
    const yc = s.batch?.startsWith('YC ') ? s.batch.slice(3) : undefined
    const more = { stage: c.stage ?? s.stage, team_size: c.team_size ?? s.team_size, location: c.location ?? (s.location || undefined), yc: c.yc ?? yc }
    if (more.stage !== c.stage || more.team_size !== c.team_size || more.location !== c.location || more.yc !== c.yc) out[s.company_id ?? s.id] = { ...c, ...more }
  }
  return out
}

/** Hard filters, score 0-100, reasons and gaps. `learned` is a -8..8 nudge from save/hide. */
export function matchJob(job: Job, company: CompanyInfo | undefined, p: Profile, now: Date, learned = 0): Match {
  const [whyNot, gaps] = hardFilter(job, company, p)
  // Most jobs are another kind of work altogether. A score would mean nothing, and leaving it
  // out halves the time a phone needs for the whole list.
  if (whyNot === OTHER_ROLE) {
    const near = nearMiss(job, company, p, whyNot)
    if (!near) return { ok: false, score: 0, whyNot, reasons: [], gaps: [] }
  }
  const reasons: string[] = []
  const [tier, phrase] = roleFit(job.title, p)
  let score = tier === 'primary' ? 35 : tier === 'also_fine' ? 22 : tier === 'fresher_only' ? 18 : 0
  if (phrase) reasons.push(`${phrase} role`)
  else gaps.push('role outside your list')
  const [s, r, g] = skillPart(job, p)
  score += s
  reasons.push(...r)
  gaps.push(...g)
  score += stackPart(job, p, gaps)
  score += levelPart(job, p, reasons, gaps)
  score += placePart(job, company, p, reasons)
  score += domainPart(job, company, p, reasons)
  score += freshPart(job, now, reasons)
  score += companyPart(job, company, p, reasons)
  const pay = salaryInr(job)
  const great = parsePay(p.pay_great)
  if (pay !== null && great && pay >= great) {
    score += 5
    reasons.push(`pays ${lakh(great)}+`)
  }
  if (learned >= 3) reasons.push('like jobs you saved')
  score += learned
  return { ok: whyNot === null, score: Math.max(0, Math.min(100, Math.round(score))), whyNot, reasons, gaps }
}

// ---------- worth a look ----------

const TECH = new Set(['software', 'backend', 'fullstack', 'frontend', 'ai', 'data_engineering', 'product_engineer', 'mobile', 'devops', 'data_science'])
const NEIGHBOURS = ['DevOps', 'Data Scientist', 'Data Analyst', 'QA', 'Security', 'Mobile', 'Solutions Engineer']

/** Why a filtered-out job is still worth a look, or null. Only one thing may be off: it asks
 *  exactly 3 years, it is a fresher role at a service company, or it is a role next to yours
 *  that takes juniors. Everything else about it must pass. */
export function nearMiss(job: Job, company: CompanyInfo | undefined, p: Profile, whyNot: string): string | null {
  const passes = (j: Job, c: CompanyInfo | undefined, q: Profile) => hardFilter(j, c, q)[0] === null
  if (whyNot === 'asks 3+ years') return passes({ ...job, exp_min: 2 }, company, p) ? 'asks 3 years, one more than usual for you' : null
  if (whyNot === 'service company') return fresherFriendly(job) && company && passes(job, { ...company, type: 'unknown' }, p) ? 'a service company, but it takes freshers' : null
  if (whyNot === OTHER_ROLE) {
    const mine = [...p.roles.primary, ...p.roles.also_fine].flatMap(roleKeys)
    const junior = fresherFriendly(job) || (job.exp_min !== undefined && job.exp_min <= 2)
    if (!junior || !mine.some((k) => TECH.has(k))) return null
    const wider = { ...p, roles: { ...p.roles, also_fine: [...p.roles.also_fine, ...NEIGHBOURS] } }
    return passes(job, company, wider) ? 'a role close to yours' : null
  }
  return null
}
