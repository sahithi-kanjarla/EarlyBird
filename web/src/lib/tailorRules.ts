// Tailoring with no AI at all, in the browser: the same choices as pipeline/tailor (jd.py,
// select.py, letters.py). It picks, orders and trims the user's own bullets and never
// rewords them, so nothing can be invented.
import { bankFacts, entryTex, renderTex, type Bank, type BankEntry, type Content } from './byok'
import { RULES } from './rules'
import { fitPage, MAX_BULLETS, pageSize, type Extras } from './onePage'
import { noDashes, type TailorResult } from './tailor'

const MUST_HEAD = /(requirements|qualifications|must[- ]haves?|what you(?:'ll)? (?:need|bring)|you have|who you are|what we(?:'re)? looking for|skills)/i
const NICE_HEAD = /(nice[- ]to[- ]have|bonus|preferred|good to have|plus\b|extra credit)/i
const OTHER_HEAD = /(benefits|perks|about us|about the company|why join|what we offer)/i

export interface Jd {
  title: string
  text: string
  skills: Map<string, { weight: number; re: RegExp; spelling: string }>
  must: string[]
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A loose match for a bank word: "multi-agent" also matches "multi agent(s)". */
export function termRe(term: string): RegExp {
  const words = term
    .replace(/\s*\(.*?\)/g, '')
    .split(/[\s/-]+/)
    .filter(Boolean)
    .map(esc)
  return new RegExp(`(?<!\\w)${words.join('[\\s/-]?')}s?(?!\\w)`, 'i')
}

function sections(text: string): [string, string] {
  const must: string[] = []
  const nice: string[] = []
  let mode = 'body'
  for (const line of text.split('\n')) {
    const short = line.trim().length < 60
    if (short && NICE_HEAD.test(line)) mode = 'nice'
    else if (short && OTHER_HEAD.test(line)) mode = 'other'
    else if (short && MUST_HEAD.test(line)) mode = 'must'
    else if (mode === 'must') must.push(line)
    else if (mode === 'nice') nice.push(line)
  }
  return [must.join('\n'), nice.join('\n')]
}

const entriesOf = (bank: Bank) => [...(bank.experience ?? []), ...(bank.projects ?? [])]
const bankTerms = (bank: Bank) => [...new Set([...Object.values(bank.skills ?? {}).flat(), ...entriesOf(bank).flatMap((e) => [...(e.tech ?? []), ...(e.fits ?? [])])])]

/** The skills a job names, how much it cares about each, and which are must-haves. */
export function readJd(title: string, text: string, bank: Bank): Jd {
  const [mustText, niceText] = sections(text)
  const head = `${title}\n${text.slice(0, 600)}`
  const terms = new Map<string, RegExp>(Object.entries(RULES.skills))
  for (const t of bankTerms(bank)) if (t.length > 2 && !Object.values(RULES.skills).some((re) => re.test(t))) terms.set(t, termRe(t))
  const skills: Jd['skills'] = new Map()
  const must: string[] = []
  for (const [name, re] of terms) {
    const hits = [...text.matchAll(new RegExp(re.source, 'gi'))]
    const inTitle = re.test(title)
    if (!hits.length && !inTitle) continue
    let weight = Math.min(hits.length, 4) + (inTitle ? 3 : 0) + (re.test(head) ? 1.5 : 0)
    if (!(name in RULES.skills)) weight *= 0.5
    if (re.test(mustText)) {
      weight += 3
      must.push(name)
    } else if (re.test(niceText)) weight -= 0.5
    const seen = (hits[0]?.[0] ?? name).trim()
    skills.set(name, { weight, re, spelling: seen !== seen.toLowerCase() ? seen : name })
  }
  const byWeight = [...skills].sort((a, b) => b[1].weight - a[1].weight)
  const fallback = byWeight.filter(([, s]) => s.weight >= 3).map(([k]) => k)
  return { title, text, skills: new Map(byWeight), must: mustText ? must : fallback.slice(0, 6) }
}

const mentions = (jd: Jd, word: string) => termRe(word).test(`${jd.title}\n${jd.text}`)

interface Pick {
  entry: BankEntry
  score: number
  matched: string[]
  bullets: { text: string; score: number }[]
  spare: string[] // its other bullets, best first
}

const STOP = new Set('about above after also build built team work with from that this will your have into using used able more than across their they them what when where which while role join'.split(' '))
const words = (t: string) => new Set((t.toLowerCase().match(/[a-z][a-z+#.]{3,}/g) ?? []).filter((w) => !STOP.has(w)))

function pickEntry(e: BankEntry, jd: Jd, jdWords: Set<string>): Pick {
  const all = [e.title, e.tagline, e.role, ...e.bullets].join(' ')
  const matched = [...jd.skills].filter(([, s]) => (e.tech ?? []).some((t) => s.re.test(t)) || s.re.test(all)).map(([k]) => k)
  let score = matched.reduce((n, k) => n + jd.skills.get(k)!.weight, 0)
  for (const f of e.fits ?? []) if (mentions(jd, f)) score += termRe(f).test(jd.title) ? 4 : 2
  const bullets = e.bullets
    .map((text) => {
      const hits = [...jd.skills.values()].filter((s) => s.re.test(text)).reduce((n, s) => n + s.weight, 0)
      const shared = [...words(text)].filter((w) => jdWords.has(w)).length
      return { text, score: hits + 0.3 * Math.min(shared, 8) + (/\d/.test(text) ? 0.5 : 0) }
    })
    .sort((a, b) => b.score - a.score)
  return { entry: e, score, matched, bullets: bullets.slice(0, 4), spare: bullets.slice(4).map((b) => b.text) }
}

/** The 2 best projects, a 3rd at half the best score, a 4th only when nearly as strong. */
function pickProjects(picks: Pick[]): Pick[] {
  const r = [...picks].sort((a, b) => b.score - a.score)
  if (!r.length || r[0].score <= 0) return r.slice(0, 2)
  const out = r.slice(0, 2)
  if (r[2]?.score >= 0.5 * r[0].score) {
    out.push(r[2])
    if (r[3]?.score >= 0.8 * r[0].score) out.push(r[3])
  }
  return out
}

/** The job's spelling of a skill, but only when it is the same thing written another way. One
 *  rule can cover related tools: a job that says "Pinecone" must not turn "Vector databases"
 *  into a tool the user never named. */
export function asJobSays(mine: string, theirs: string): string {
  const key = (t: string) =>
    t
      .toLowerCase()
      .replace(/\s*\(.*?\)/g, '')
      .replace(/[^a-z0-9+#]|(?:\.?js|s)$/g, '')
  if (key(mine) === key(theirs)) return theirs
  return RULES.sameSkill.some((same) => same.has(mine.toLowerCase()) && same.has(theirs.toLowerCase())) ? theirs : mine
}

/** Skills the job names first, in its spelling; then skills the chosen entries use. */
function pickSkills(bank: Bank, jd: Jd, chosen: Pick[]): [string, string[]][] {
  const used = chosen.flatMap((p) => p.entry.tech ?? []).join(' ')
  const out: [string, string[]][] = []
  for (const [group, names] of Object.entries(bank.skills ?? {})) {
    const named: [number, string][] = []
    const shown: string[] = []
    for (const name of names) {
      const rule = Object.entries(RULES.skills).find(([, re]) => re.test(name))
      const hit = jd.skills.get(rule?.[0] ?? name)
      if (hit) named.push([hit.weight, asJobSays(name, hit.spelling)])
      else if ((rule?.[1] ?? termRe(name)).test(used)) shown.push(name)
    }
    const items = [...new Set([...named.sort((a, b) => b[0] - a[0]).map(([, n]) => n), ...shown])].slice(0, 8)
    if (items.length) out.push([group, items])
  }
  return out
}

/** Everything else in the bank that is true and could fill a short page, most useful first.
 *  Entries marked `when_relevant` that don't fit this job stay out. */
export function extrasFor(bank: Bank, jd: Jd, c: Content): Extras {
  const jdWords = words(jd.text)
  const pick = (e: BankEntry) => pickEntry(e, jd, jdWords)
  const chosen = [...c.experience, ...c.projects]
  const on = new Set(chosen.map((x) => x.entry.id))
  const asChosen = (p: Pick) => ({ entry: p.entry, bullets: p.bullets.map((b) => b.text) })
  const others = (bank.projects ?? []).filter((e) => !on.has(e.id)).map(pick).sort((a, b) => b.score - a.score)
  const shown = c.skills.flatMap(([, items]) => items)
  const rule = (name: string) => Object.values(RULES.skills).find((re) => re.test(name)) ?? termRe(name)
  return {
    bullets: chosen.flatMap((x) => {
      const p = pick(x.entry)
      // An AI may have reworded or left out some: only add when none of them can be a repeat.
      const all = [...p.bullets.map((b) => b.text), ...p.spare]
      const known = x.from ? x.from.map((i) => x.entry.bullets[i]) : x.bullets
      return all.filter((t) => !known.includes(t)).slice(0, MAX_BULLETS).map((text) => ({ id: x.entry.id, text }))
    }),
    related: others.filter((p) => p.score > 0).map(asChosen),
    unrelated: others.filter((p) => p.score <= 0).map(asChosen),
    achievements: (bank.achievements ?? []).map((a) => a.text).filter((t) => !c.achievements.includes(t)),
    skills: Object.entries(bank.skills ?? {}).flatMap(([g, names]): [string, string[]][] => {
      const left = names.filter((n) => !shown.some((s) => rule(n).test(s)))
      return left.length ? [[g, left]] : []
    }),
    jobs: (bank.experience ?? []).filter((e) => !on.has(e.id) && (e.include ?? 'auto') === 'auto').map((e) => asChosen(pick(e))),
  }
}

/** How related an entry is to the job, for cutting the weakest first. */
export function scorer(jd: Jd): (e: BankEntry) => number {
  const jdWords = words(jd.text)
  const seen = new Map<string, number>()
  return (e) => {
    if (!seen.has(e.id)) seen.set(e.id, pickEntry(e, jd, jdWords).score)
    return seen.get(e.id)!
  }
}

export function tailorRules(job: { title: string; company: string; text: string }, bank: Bank, template: string): TailorResult {
  const jd = readJd(job.title, job.text, bank)
  const jdWords = words(jd.text)
  const experience = (bank.experience ?? [])
    .map((e) => pickEntry(e, jd, jdWords))
    .filter((p) => {
      const how = p.entry.include ?? 'auto'
      return how === 'always' || (p.entry.when ?? []).some((w) => mentions(jd, w)) || (how === 'auto' && p.score > 0)
    })
  const projects = pickProjects((bank.projects ?? []).map((e) => pickEntry(e, jd, jdWords)))
  const fit = (fits: string[] = []) => fits.reduce((n, f) => n + (mentions(jd, f) ? (termRe(f).test(jd.title) ? 2 : 1) : 0), 0)
  const best = [...(bank.summaries ?? [])].sort((a, b) => fit(b.fits) - fit(a.fits))[0]
  const ach = bank.achievements ?? []
  const always = ach.filter((a) => a.include === 'always').map((a) => a.text)
  const extra = ach
    .filter((a) => a.include !== 'always' && fit(a.tags) > 0)
    .sort((a, b) => fit(b.tags) - fit(a.tags))
    .slice(0, 3)
    .map((a) => a.text)

  const first: Content = {
    summary: best?.text ?? `[summary: one or two lines on why you fit ${job.title}]`,
    skills: pickSkills(bank, jd, [...experience, ...projects]),
    experience: experience.map((p) => ({ entry: p.entry, bullets: p.bullets.map((b) => b.text) })),
    projects: projects.map((p) => ({ entry: p.entry, bullets: p.bullets.map((b) => b.text) })),
    achievements: [...always, ...extra],
  }
  const { content: c, cut, full, short } = fitPage(bank, first, extrasFor(bank, jd, first), scorer(jd), pageSize(template))
  const shownProjects = c.projects.map((x) => pickEntry(x.entry, jd, jdWords))
  const tex = template ? renderTex(template, bank, c) : ''
  const facts = `${bankFacts(bank)}\n${entriesOf(bank).flatMap((e) => e.fits ?? []).join('\n')}`
  const plain = `${[c.summary, ...c.skills.flatMap(([, i]) => i)].join(' ')} ${[...c.experience, ...c.projects].map((x) => entryTex(x, 'project')).join(' ')}`
  const top = [...jd.skills].slice(0, 10)
  const shown = top.filter(([, s]) => s.re.test(plain)).map(([, s]) => s.spelling)
  const leftOff = top.filter(([, s]) => !s.re.test(plain) && s.re.test(facts)).map(([, s]) => s.spelling)
  const years = /(\d{1,2})\s*\+?\s*(?:(?:-|–|to)\s*\d{1,2}\s*\+?\s*)?(?:years?|yrs?)/i.exec(job.text)
  const gaps = [
    ...[...jd.skills].filter(([k, s]) => jd.must.includes(k) && !s.re.test(facts)).map(([, s]) => s.spelling),
    ...(years && Number(years[1]) > 0 && Number(years[1]) <= 20 ? [`${years[1]}+ years of experience`] : []),
  ]
  return {
    mode: 'rules',
    tex,
    content: c,
    notes: [
      `Projects: ${shownProjects.map((p) => `${p.entry.title} (${p.matched.slice(0, 3).join(', ') || 'closest fit'})`).join('; ')}.`,
      `Keywords covered: ${shown.join(', ') || 'none of its named skills'}${leftOff.length ? `; you have but left off: ${leftOff.join(', ')}` : ''}.`,
      `Must-haves you don't meet: ${gaps.join(', ') || 'none found in the description'}.`,
    ],
    projects: c.projects.map((p) => p.entry.title ?? p.entry.id),
    gaps,
    refused: [],
    cut,
    full,
    short,
    pages: null,
    ...letters(job, bank, c, [...projects, ...experience], top.slice(0, 3).map(([, s]) => s.spelling)),
  }
}

/** Plain drafts from the same facts. What we can't know stays a [bracket]. */
function letters(job: { title: string; company: string }, bank: Bank, c: Content, picks: Pick[], cares: string[]) {
  const name = bank.person?.name ?? '[your name]'
  const summary = c.summary.replace(/\*\*/g, '')
  const first = summary.split('. ')[0].replace(/\.$/, '')
  const proof = [...picks]
    .sort((a, b) => b.score - a.score)
    .filter((p) => p.bullets.length)
    .slice(0, 2)
    .map((p) => `${p.entry.title ?? p.entry.org}: ${p.bullets[0].text.replace(/\*\*/g, '')}`)
  const hook = `[hook: one specific, recent thing about ${job.company}]`
  const cover = ['Dear Hiring Manager,', `I'm applying for the ${job.title} role at ${job.company}. ${hook}`, summary, `Two pieces of my work match what you are asking for (${cares.join(', ') || 'what the role needs'}):\n${proof.map((p) => `- ${p}`).join('\n')}`, `I'd be glad to talk about how I can help ${job.company}. My resume is attached.`, `Best regards,\n${name}`]
  const email = ['Hi [name],', `${hook} I'd like to be considered for the ${job.title} role. About me: ${first}.`, proof[0] ?? summary, 'My resume is attached. Would you be open to a short call?', `Thanks,\n${name}`]
  let note = `Hi [name], I'm applying for ${job.title} at ${job.company}. ${first}. Would love to connect.`
  if (note.length > 300) note = `${note.slice(0, 299).replace(/\s+\S*$/, '')}…`
  return { cover_letter: noDashes(cover.join('\n\n')), email_subject: `${job.title}: ${name}`, email: noDashes(email.join('\n\n')), linkedin: noDashes(note) }
}
