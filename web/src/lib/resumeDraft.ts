// From the words of a resume to a form the person checks. No AI, and no guessing: every value is
// copied from the resume, a value we are not sure about is marked, and lines we could not place
// are shown so the person can put them where they belong. Nothing is saved before they agree.
import type { Bank, BankEntry } from './byok'
import { courseDates } from './helperDetails'
import type { Profile } from './profile'
import type { Contact } from './resumeHeader'
import type { Line, ResumeText } from './resumeText'

export interface DraftEntry {
  /** Of the saved entry it came from, so its other fields are kept. */
  id?: string
  title: string // project name, or the role in a job
  org: string // jobs only
  dates: string
  location: string
  link: string // projects only
  tech: string[]
  bullets: string[]
  /** We could not tell which of the texts is which. */
  unsure?: boolean
}
export interface DraftSchool {
  degree: string
  school: string
  dates: string
  detail: string
  unsure?: boolean
}
export interface Draft {
  name: string
  email: string
  phone: string
  city: string
  links: string[]
  year: string
  education: DraftSchool[]
  experience: DraftEntry[]
  projects: DraftEntry[]
  skills: { group: string; items: string[] }[]
  achievements: string[]
  summaries: string[]
  /** Lines from the resume that are nowhere above. */
  left: string[]
}

export const emptyEntry = (): DraftEntry => ({ title: '', org: '', dates: '', location: '', link: '', tech: [], bullets: [] })
export const emptyDraft = (): Draft => ({ name: '', email: '', phone: '', city: '', links: [], year: '', education: [], experience: [], projects: [], skills: [], achievements: [], summaries: [], left: [] })

type Section = 'education' | 'experience' | 'projects' | 'skills' | 'achievements' | 'summary' | 'other'
const HEADINGS: [Section, RegExp][] = [
  ['education', /^(education|academics?|academic (background|details|qualifications?|record)|educational (background|qualifications?)|qualifications?)$/],
  ['experience', /^((work|professional|industry|relevant|internship) )?(experience|experiences|history)$|^(employment|employment history|internships?|work|experience and internships|internships? and (work )?experience)$/],
  ['projects', /^((academic|personal|key|selected|notable|major|side|technical|relevant) )*projects?( work| experience)?$/],
  ['skills', /^((technical|key|core|professional|programming) )*(skills?|competenc(y|ies)|skill set|proficienc(y|ies))( summary)?$|^(technologies|tools and technologies|skills and (tools|technologies|interests)|technical expertise)$/],
  ['achievements', /^((key|academic) )?(achievements?|awards?|honou?rs?|accomplishments?|certifications?|certificates?|(achievements?|awards?|honou?rs?|certifications?|courses|leadership|activities) and (achievements?|awards?|honou?rs?|certifications?|certificates?))$/],
  ['summary', /^((professional|career|executive) )?(summary|profile|objective|about|about me)$/],
  ['other', /^(positions? of responsibility|responsibilities|leadership( experience)?|extra ?curricular( activities)?|activities|languages( known)?|interests|hobbies|hobbies and interests|publications?|(relevant )?course ?work|volunteer(ing)?( experience)?|references|declaration|personal (details|information)|strengths|training|workshops)$/],
]
export function headingOf(line: string): Section | null {
  const s = line.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()
  return s && s.split(' ').length <= 5 ? (HEADINGS.find(([, re]) => re.test(s))?.[0] ?? null) : null
}

const BULLET = /^\s*(?:[•●▪■◦‣∙·⁃➢➤►❖✓✔○\uf0b7\uf0a7*]|[-–—](?=\s))\s*/
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?'
const POINT = `(?:(?:${MONTH}|summer|winter|spring|fall|autumn)[\\s,']*\\d{2,4}|\\d{1,2}\\s*/\\s*\\d{4}|(?:19|20)\\d\\d)`
const DATES = new RegExp(`\\(?\\b(?:expected\\s+)?${POINT}(?:\\s*(?:-+|–|—|to|till|until)\\s*(?:${POINT}|present|current|now|ongoing|today|\\d{2}\\b)|(?:\\s*\\(?expected\\)?))?\\)?`, 'i')
const URL_RE = /\b(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9-]+\.)+(?:com|in|io|dev|org|net|app|me|ai|co|tech|xyz|site|page|edu|gov)(?:\/[^\s|,;)•]*)?/gi
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/
const PHONE = /(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,5}\)[\s-]?)?\d(?:[\s-]?\d){8,11}/
const ROLE = /\b(intern|internship|engineer|developer|analyst|manager|assistant|associate|consultant|designer|trainee|lead|scientist|researcher|tutor|teacher|ambassador|coordinator|executive|administrator|specialist|freelancer|architect|officer|head|founder|volunteer|programmer|tester|writer)\b/i
const SCHOOL = /\b(universit\w*|college|institute|school|academy|vidyalaya\w*|iit|nit|iiit|bits|polytechnic|jntuh?|vit|srm)\b/i
const DEGREE = /\b(b\.?\s?tech|b\.?\s?e\b|b\.?\s?sc|b\.?\s?com|b\.?\s?a\b|bca|bba|m\.?\s?tech|m\.?\s?sc|mca|mba|ph\.?\s?d|bachelor\w*|master\w*|diploma|intermediate|higher secondary|secondary|class (x|xii|10|12)|10th|12th|ssc|hsc|cbse|icse|minor|major|associate degree)\b/i
const MARKS = /\b(c?gpa|percent\w*|grade|score|marks)\b|\d\s*%|\d\s*\/\s*10\b/i

const clean = (s: string) => s.replace(/^[\s|,;:•·–—-]+|[\s|,;•·–—-]+$/g, '').trim()
const withHttps = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u}`).replace(/[.,]$/, '')
/** Split a list at commas, but not inside brackets: "AWS (S3, EC2), Docker". */
export const splitList = (s: string): string[] => s.split(/(?:,(?!\d{3}\b)|[;•|·\t])\s*(?![^()]*\))/).map(clean).filter(Boolean)

function takeDates(line: string): [string, string] {
  // A year inside a sentence or a name ("Hackathon 2024 winner") is only a date at the end or alone.
  const m = DATES.exec(line)
  if (!m) return [line, '']
  const after = line.slice(m.index + m[0].length)
  const before = line.slice(0, m.index)
  if (clean(after) && clean(before) && !/[\t|]\s*$/.test(before) && !/^\s*[\t|]/.test(after)) return [line, '']
  return [clean(`${before}\t${after}`), clean(m[0].replace(/^\(|\)$/g, ''))]
}
const partsOf = (line: string) => line.split(/\t|\s\|\s|\s[–—]\s|\s-\s/).map(clean).filter(Boolean)

/** A list like "Python, FastAPI, Docker": short items, no sentence. */
const isList = (s: string) => {
  const items = splitList(s)
  return items.length > 1 && items.every((x) => x.split(' ').length <= 4) && !/\.$/.test(s)
}
const LINK_WORD = /^\W*(?:(?:live|source|github|project|video)\s*)?(?:links?|github|live|demo|code|source|repo(?:sitory)?|website|certificate|video|url)\W*$/i
const TECH = /^(?:tech(?:nolog(?:y|ies))?(?: stack| used)?|tools?(?: used)?|stack|built with|skills used|environment)\s*[:–-]\s*/i

interface Block {
  head: string[]
  bullets: string[]
}
/** Title lines, then their bullets. A line under a bullet that is not a new title continues it. */
function blocks(lines: Line[]): Block[] {
  const out: Block[] = []
  const drawn = lines.some((l) => BULLET.test(l.text))
  const edge = Math.min(...lines.map((l) => l.indent))
  for (const { text: raw, indent } of lines) {
    const last = out.at(-1)
    // No bullet signs at all: lines set in from the edge, under a title, are the bullets.
    const before = last?.bullets.at(-1) ?? ''
    const setIn = !drawn && !!last?.head.length && indent > edge + 6 && !(before && (/^[a-z(]/.test(raw) || (before.length > 60 && !/[.!?]$/.test(before))))
    if (BULLET.test(raw) || setIn) {
      const text = raw.replace(BULLET, '').replace(/\t/g, ' ').trim()
      if (!text) continue
      if (last) last.bullets.push(text)
      else out.push({ head: [], bullets: [text] })
    } else if (last?.bullets.length) {
      const goesOn = (!drawn && indent > edge + 6) || !raw.includes('\t') && !takeDates(raw)[1] && !TECH.test(raw) && (/^[a-z(%&+\d]/.test(raw) || (!/[.!?]$/.test(last.bullets.at(-1)!) && last.bullets.at(-1)!.length > 60 && !/\s\|\s/.test(raw)))
      if (goesOn) last.bullets[last.bullets.length - 1] += (/[a-z]-$/.test(last.bullets.at(-1)!) ? '' : ' ') + raw
      else out.push({ head: [raw], bullets: [] })
    } else if (last) last.head.push(raw)
    else out.push({ head: [raw], bullets: [] })
  }
  return out
}

function entry(b: Block, kind: 'job' | 'project', links: string[]): DraftEntry {
  const e = { ...emptyEntry(), bullets: [...b.bullets] }
  const texts: string[] = []
  for (const raw of b.head) {
    let line = raw
    if (TECH.test(line)) {
      e.tech.push(...splitList(line.replace(TECH, '')))
      continue
    }
    for (const u of line.match(URL_RE) ?? []) {
      if (/^[A-Z]?\w+\.(js|io|ai)$/i.test(u) && !u.includes('/')) continue // "Node.js", "Socket.io"
      if (!e.link) e.link = withHttps(u)
      line = line.replace(u, ' ')
    }
    const [rest, dates] = takeDates(line)
    if (dates && !e.dates) e.dates = dates
    const kept = dates && !e.dates.includes(dates) ? line : rest
    for (const p of partsOf(kept)) {
      if (kind === 'project' && texts.length && isList(p)) e.tech.push(...splitList(p).filter((x) => !LINK_WORD.test(x)))
      else if (!LINK_WORD.test(p)) texts.push(p)
    }
  }
  if (kind === 'project') {
    e.title = texts.shift() ?? ''
    e.unsure = !e.title
    // Prose under the title, with no bullet in front of it, is still what the person wrote.
    e.bullets = [...texts, ...e.bullets]
  } else {
    // "Software Intern, Acme" on one line.
    if (texts.length === 1 && /, | at /.test(texts[0])) texts.splice(0, 1, ...texts[0].split(/, | at /).map(clean))
    const role = texts.findIndex((t) => ROLE.test(t))
    if (role >= 0) e.title = texts.splice(role, 1)[0]
    e.org = texts.shift() ?? ''
    e.location = texts.find((t) => t.length < 40) ?? ''
    if (e.location) texts.splice(texts.indexOf(e.location), 1)
    e.bullets = [...texts, ...e.bullets]
    e.unsure = !e.title || !e.org
  }
  // A link hidden behind a word like "GitHub": only when its last part is exactly the project's name.
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const name = plain(e.title.split(':')[0])
  if (!e.link && kind === 'project' && name) e.link = links.find((l) => plain(l.replace(/\/+$/, '').split('/').at(-1) ?? '') === name) ?? ''
  return e
}

function schools(lines: string[]): DraftSchool[] {
  const out: DraftSchool[] = []
  let cur: DraftSchool | null = null
  for (const raw of lines) {
    const [rest, dates] = takeDates(raw.replace(BULLET, ''))
    for (const p of rest.split(/\t|\s\|\s/).map(clean).filter(Boolean)) {
      const kind = SCHOOL.test(p) && !/^(b|m)\.?\s?(tech|e|sc)\b/i.test(p) ? 'school' : DEGREE.test(p) ? 'degree' : 'detail'
      if (!cur || (kind !== 'detail' && cur[kind])) out.push((cur = { degree: '', school: '', dates: '', detail: '' }))
      cur[kind] = kind === 'detail' && cur.detail ? `${cur.detail}, ${p}` : p
      if (kind === 'detail' && !MARKS.test(p) && p.length > 60) cur.unsure = true
    }
    if (dates) {
      if (!cur) out.push((cur = { degree: '', school: '', dates: '', detail: '' }))
      cur.dates ||= dates
    }
  }
  return out.map((s) => ({ ...s, unsure: s.unsure || !s.degree || !s.school }))
}

function skillGroups(lines: string[]): Draft['skills'] {
  const out: Draft['skills'] = []
  for (const raw of lines) {
    const line = raw.replace(BULLET, '')
    const m = /^([A-Za-z][\w &/+,-]{1,40}?)\s*[:\t]\s*(.+)$/.exec(line)
    const last = out.at(-1)
    if (m) out.push({ group: clean(m[1]), items: splitList(m[2]) })
    else if (last && (/^[a-z(]/.test(line) || /,\s*$/.test(lines[lines.indexOf(raw) - 1] ?? ''))) last.items.push(...splitList(line))
    else if (last?.group === 'Skills') last.items.push(...splitList(line))
    else out.push({ group: 'Skills', items: splitList(line) })
  }
  return out.map((g) => ({ ...g, items: [...new Set(g.items)] })).filter((g) => g.items.length)
}

/** Lines of prose, with wrapped lines joined. */
function items(lines: Line[]): string[] {
  if (lines.some((l) => BULLET.test(l.text))) return blocks(lines).flatMap((b) => [...b.head, ...b.bullets])
  return lines.map((l) => l.text.replace(/\t/g, ' '))
}

const MAX_LINES = 600
const MAX_LINE = 1000

export function draftFrom({ lines: all, links }: ResumeText): Draft {
  // Far more than any resume. A strange file must not keep the page busy.
  const lines = all.slice(0, MAX_LINES).map((l) => ({ ...l, text: l.text.slice(0, MAX_LINE) }))
  const d = emptyDraft()
  const parts: Record<Section, Line[]> = { education: [], experience: [], projects: [], skills: [], achievements: [], summary: [], other: [] }
  const top: string[] = []
  let at: Section | null = null
  for (const line of lines) {
    const h = headingOf(line.text)
    if (h) {
      at = h
      if (h === 'other') parts.other.push(line)
    } else if (at) parts[at].push(line)
    else top.push(line.text)
  }
  const texts = (s: Section) => parts[s].map((l) => l.text)

  const web = links.filter((l) => /^https?:/i.test(l))
  const headText = top.join('\n')
  const everything = lines.map((l) => l.text).join('\n')
  d.email = EMAIL.exec(headText)?.[0] ?? links.find((l) => /^mailto:/i.test(l))?.slice(7).split('?')[0] ?? EMAIL.exec(everything)?.[0] ?? ''
  d.phone = PHONE.exec(headText)?.[0].trim() ?? ''
  const bare = (l: string) => l.replace(/^https?:\/\/(www\.)?|\/$/gi, '').toLowerCase()
  d.links = [...(headText.replace(new RegExp(EMAIL, 'g'), ' ').match(URL_RE) ?? []).map(withHttps), ...web.filter((l) => /linkedin\.com\/in\/|github\.com\/[^/]+\/?$/i.test(l))]
    .filter((l, i, all) => all.findIndex((x) => bare(x) === bare(l)) === i)
    .slice(0, 6)
  const name = top.findIndex((l) => /^[\p{L}][\p{L}.' -]+$/u.test(l) && l.split(' ').length <= 5)
  if (name >= 0) d.name = top[name]
  const rest = top.flatMap((l, i) => (i === name ? [] : l.replace(new RegExp(EMAIL, 'g'), '|').replace(PHONE, '|').replace(URL_RE, '|').split(/[|•·\t]/)))
    .map(clean)
    .filter((x) => /\p{L}{2}/u.test(x) && !LINK_WORD.test(x) && !/^(linkedin|portfolio|e-?mail|phone|mobile|leetcode)$/i.test(x))
  if (rest.length === 1 && /^[\p{L} ]+(, *[\p{L} ]+){0,2}$/u.test(rest[0]) && rest[0].length <= 40) d.city = rest[0].split(',')[0].trim()
  else d.left.push(...rest)

  d.education = schools(texts('education'))
  // Only the end of the first range, as written. The person checks it.
  d.year = (d.education[0]?.dates.match(/(?:19|20)\d\d/g) ?? []).at(-1) ?? ''
  d.experience = blocks(parts.experience).map((b) => entry(b, 'job', web))
  d.projects = blocks(parts.projects).map((b) => entry(b, 'project', web))
  d.skills = skillGroups(texts('skills'))
  d.achievements = items(parts.achievements)
  const about = texts('summary').join(' ').replace(/\s+/g, ' ').trim()
  if (about) d.summaries = [about]
  d.left.push(...texts('other').map((l) => l.replace(/\t/g, '  ')))
  // Whatever else did not make it into the form is shown too, so nothing disappears quietly.
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? []
  const have = new Set(words(JSON.stringify(d)))
  for (const l of lines) {
    const missing = words(l.text).filter((w) => !have.has(w))
    if (!headingOf(l.text) && missing.length && missing.length >= words(l.text).length / 2 && !splitList(l.text).every((x) => LINK_WORD.test(x))) d.left.push(l.text.replace(/\t/g, '  '))
  }
  return d
}

// ---- the form <-> what is saved ----

/** As the form shows it: one line, and a year written as a number is text too. */
const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim() : '')
const datesOf = (v: unknown) => text(v).replace(/ -- /g, ' - ')
const linkKey = (links: Record<string, string> | undefined) => Object.keys(links ?? {})[0]

export function draftFromSaved(bank: Bank | null, p: Profile | null, c: Contact): Draft {
  const to = (e: BankEntry, job: boolean): DraftEntry => ({
    id: e.id,
    title: text(job ? e.role : e.title),
    org: text(e.org),
    dates: datesOf(e.dates),
    location: text(e.location),
    link: text(Object.values(e.links ?? {})[0]),
    tech: (e.tech ?? []).map(text),
    bullets: e.bullets.map(text),
  })
  return {
    ...emptyDraft(),
    name: text(bank?.person?.name) || (p?.name ?? ''),
    email: c.email,
    phone: c.phone,
    city: p?.home_city ?? '',
    links: Object.values((p?.links ?? {}) as Record<string, unknown>).filter((x): x is string => typeof x === 'string'),
    year: p?.grad_year ? String(p.grad_year) : '',
    education: (bank?.education ?? []).map((e) => ({ degree: text(e.degree), school: text(e.school), dates: datesOf(e.dates), detail: text(e.detail) })),
    experience: (bank?.experience ?? []).map((e) => to(e, true)),
    projects: (bank?.projects ?? []).map((e) => to(e, false)),
    skills: Object.entries(bank?.skills ?? {}).map(([group, items]) => ({ group, items: items.map(text) })),
    achievements: (bank?.achievements ?? []).map((a) => text(a.text)),
    summaries: (bank?.summaries ?? []).map((s) => text(s.text)),
  }
}

const like = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\d]/gu, '') === b.toLowerCase().replace(/[^\p{L}\d]/gu, '')

/** A newer PDF on top of what is saved: parts the PDF does not have stay, and a job or project with
 *  the same name keeps what the PDF cannot say about it (tags, notes). All of it is shown to check. */
export function onTopOf(pdf: Draft, saved: Draft): Draft {
  const same = (list: DraftEntry[], old: DraftEntry[]) => {
    const free = [...old]
    return list.map((e) => {
      const i = free.findIndex((o) => like(o.title.split(':')[0], e.title.split(':')[0]) && like(o.org, e.org))
      if (i < 0) return e
      const [o] = free.splice(i, 1)
      return { ...e, id: o.id, link: e.link || o.link, tech: e.tech.length ? e.tech : o.tech }
    })
  }
  const or = <T extends string | unknown[]>(a: T, b: T): T => (a.length ? a : b)
  return {
    name: or(pdf.name, saved.name),
    email: or(pdf.email, saved.email),
    phone: or(pdf.phone, saved.phone),
    city: or(pdf.city, saved.city),
    links: or(pdf.links, saved.links),
    year: or(pdf.year, saved.year),
    education: or(pdf.education, saved.education),
    experience: or(same(pdf.experience, saved.experience), saved.experience),
    projects: or(same(pdf.projects, saved.projects), saved.projects),
    skills: or(pdf.skills, saved.skills),
    achievements: or(pdf.achievements, saved.achievements),
    summaries: or(pdf.summaries, saved.summaries),
    left: pdf.left,
  }
}

/** What stops the form from being saved, in plain words. */
export function problems(d: Draft): string[] {
  const out: string[] = []
  if (!d.name.trim()) out.push('Add your name.')
  if (d.year.trim() && !/^(19|20)\d\d$/.test(d.year.trim())) out.push('Write the year with four digits, like 2026.')
  if (d.email.trim() && !new RegExp(`^${EMAIL.source}$`).test(d.email.trim())) out.push('Check your email address.')
  for (const e of d.projects) if (!e.title.trim() && e.bullets.some((b) => b.trim())) out.push('One project has no name.')
  for (const e of d.experience) if (!e.title.trim() && !e.org.trim() && e.bullets.some((b) => b.trim())) out.push('One job has no role and no company.')
  for (const l of d.links) if (l.trim() && !/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(l.trim())) out.push(`This link does not look right: ${l}`)
  if (![...d.projects, ...d.experience].some((e) => (e.title.trim() || e.org.trim()) && e.bullets.some((b) => b.trim()))) out.push('Add at least one project or job, with a line about what you did.')
  return [...new Set(out)]
}

/** What would help, without stopping anyone from saving. */
export function tips(d: Draft): string[] {
  const out: string[] = []
  const school = d.education[0]
  if (school?.dates.trim() && !courseDates(school.dates).start) out.push('Add months to your course dates, like “Aug 2022 - Jun 2026”. Forms ask for them, and guess January when they are missing.')
  const bare = d.projects.filter((p) => p.title.trim() && p.bullets.some((b) => b.trim()) && !p.bullets.some((b) => /\d/.test(b)))
  if (bare.length) out.push(`Add one real result to ${bare.slice(0, 3).map((p) => p.title.trim()).join(', ')}: how many users, how fast, how accurate, how much time it saves.`)
  const noLink = d.projects.filter((p) => p.title.trim() && !p.link.trim())
  if (noLink.length) out.push(`Add a GitHub or live link to ${noLink.slice(0, 3).map((p) => p.title.trim()).join(', ')}.`)
  return out
}

const full = (l: string[]) => l.map((x) => x.trim()).filter(Boolean)
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'entry'
const linkName = (url: string) => (/github\.com/i.test(url) ? 'github' : /linkedin\.com/i.test(url) ? 'linkedin' : 'live')

/** The project bank this form stands for. Fields the form does not show (tags, notes) are kept. */
export function bankFrom(d: Draft, old: Bank | null): Bank {
  const before = new Map([...(old?.experience ?? []), ...(old?.projects ?? [])].map((e) => [e.id, e]))
  const used = new Set<string>()
  const make = (e: DraftEntry, job: boolean): BankEntry => {
    const was = e.id ? before.get(e.id) : undefined
    let id = was?.id ?? slug(job ? e.org || e.title : e.title)
    for (let n = 2; used.has(id) || (!was && before.has(id)); n++) id = `${slug(job ? e.org || e.title : e.title)}-${n}`
    used.add(id)
    // The form shows only the first link. The others are not touched.
    const links = { ...was?.links }
    const shown = linkKey(was?.links)
    if (e.link.trim() !== text(links[shown])) {
      const url = e.link.trim() && withHttps(e.link.trim())
      if (url) links[shown ?? linkName(url)] = url
      else delete links[shown]
    }
    const keep = (key: 'title' | 'org' | 'role' | 'location', now: string) => (was && text(was[key]) === now.trim() ? was[key] : now.trim())
    const bullets = full(e.bullets).map((b) => was?.bullets.find((o) => text(o) === b) ?? b)
    const dates = was && datesOf(was.dates) === e.dates.trim() ? was.dates : e.dates.trim()
    const out: BankEntry = { ...was, id, bullets, tech: full(e.tech), dates, ...(job ? { role: keep('role', e.title), org: keep('org', e.org), location: keep('location', e.location) } : { title: keep('title', e.title) }) }
    if (Object.keys(links).length) out.links = links
    else delete out.links
    return out
  }
  const some = (e: DraftEntry) => e.title.trim() || e.org.trim() || full(e.bullets).length
  /** Each text keeps the tags it had: found by its words, or by its place when only the words changed. */
  const keepText = <T extends { text: string }>(texts: string[], olds: T[] = []): (T | { text: string })[] => {
    const now = full(texts)
    const exact = now.map((t) => olds.find((o) => text(o.text) === text(t)))
    return now.map((t, i) => exact[i] ?? (now.length === olds.length && !exact.includes(olds[i]) ? { ...olds[i], text: t } : { text: t }))
  }
  const skills: Record<string, string[]> = {}
  for (const g of d.skills) {
    const name = g.group.trim() || 'Skills'
    const items = [...new Set([...(skills[name] ?? []), ...full(g.items)])]
    if (items.length) skills[name] = items
  }
  const school = (e: DraftSchool) => {
    const was = old?.education?.find((o) => text(o.degree) === e.degree.trim() && text(o.school) === e.school.trim())
    return { ...was, degree: e.degree.trim(), school: e.school.trim(), dates: was && datesOf(was.dates) === e.dates.trim() ? was.dates : e.dates.trim(), detail: e.detail.trim() }
  }
  return {
    ...old,
    person: { ...old?.person, name: d.name.trim() },
    education: d.education.map(school).filter((e) => e.degree || e.school),
    skills,
    summaries: keepText(d.summaries, old?.summaries),
    experience: d.experience.filter(some).map((e) => make(e, true)),
    projects: d.projects.filter(some).map((e) => make(e, false)),
    achievements: keepText(d.achievements, old?.achievements),
  }
}

/** The profile fields the same form answers. Skills are added, never taken away. */
export function profileFrom(d: Draft, p: Profile): Profile {
  const have = new Set(p.skills.map((s) => s.toLowerCase()))
  const add = full(d.skills.flatMap((g) => g.items)).filter((s) => s.length <= 40 && !have.has(s.toLowerCase()))
  const old = Object.entries((p.links ?? {}) as Record<string, unknown>)
  const links: Record<string, string> = {}
  for (const url of full(d.links).map(withHttps)) {
    const base = old.find(([, u]) => u === url)?.[0] ?? (linkName(url) === 'live' ? 'website' : linkName(url))
    let k = base
    for (let n = 2; k in links; n++) k = `${base}${n}`
    links[k] = url
  }
  return {
    ...p,
    name: d.name.trim(),
    home_city: d.city.trim() || p.home_city,
    degree: d.education[0]?.degree.trim() || p.degree,
    grad_year: Number(d.year) || p.grad_year,
    skills: [...p.skills, ...new Set(add)],
    links,
  }
}
