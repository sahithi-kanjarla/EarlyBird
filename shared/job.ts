// Which job is a page about? Used by the web app and the extension, so both always agree.

export const SYSTEMS = ['greenhouse', 'lever', 'ashby', 'keka', 'zoho_recruit'] as const
export type System = (typeof SYSTEMS)[number]

const HOSTS: Record<System, RegExp> = {
  greenhouse: /^(boards|job-boards)(\.eu)?\.greenhouse\.io$/,
  lever: /^jobs(\.eu)?\.lever\.co$/,
  ashby: /^jobs\.ashbyhq\.com$/,
  keka: /^[a-z0-9-]+\.keka\.com$/,
  zoho_recruit: /^[a-z0-9-]+\.zohorecruit\.(com|in|eu)$/,
}

/** Their forms always ask to read letters off a picture, so a person has to finish them. */
export const NEEDS_PERSON: readonly System[] = ['keka', 'zoho_recruit']
/** These give every company an address of its own: the helper asks for that one address. */
export const OWN_ADDRESS: readonly System[] = ['keka', 'zoho_recruit']

/** A feed id like "lever:Sprinto:<uuid>", in the one spelling used to compare jobs. */
export const jobKey = (id: string): string => id.toLowerCase()

export const systemOf = (id: string): System | null => SYSTEMS.find((s) => id.toLowerCase().startsWith(`${s}:`)) ?? null

function parse(url: string): URL | null {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && !u.username && !u.password && !u.port ? u : null
  } catch {
    return null
  }
}

const word = (s: string | null | undefined): string => {
  try {
    return s ? decodeURIComponent(s) : ''
  } catch {
    return ''
  }
}

/** A value given once. Given twice, a site could read the other one: then it is not sure. */
const once = (u: URL, name: string): string | null => {
  const all = u.searchParams.getAll(name)
  return all.length === 1 ? all[0] : null
}

/** The key of the job a hiring system's own page is about, or null when the address does not say. */
export function keyFromUrl(url: string): string | null {
  const u = parse(url)
  if (!u) return null
  const path = u.pathname.split('/').filter(Boolean).map(word)
  const make = (system: System, slug?: string | null, id?: string | null): string | null =>
    slug && id && /^[\w.\- ]+$/.test(slug) && /^[\w-]+$/.test(id) ? jobKey(`${system}:${slug}:${id}`) : null
  if (HOSTS.greenhouse.test(u.hostname)) {
    if (path[0] === 'embed') return make('greenhouse', once(u, 'for'), once(u, 'token'))
    return path[1] === 'jobs' ? make('greenhouse', path[0], path[2]) : null
  }
  if (HOSTS.lever.test(u.hostname)) return make('lever', path[0], path[1])
  if (HOSTS.ashby.test(u.hostname)) return make('ashby', path[0], path[1])
  if (HOSTS.keka.test(u.hostname)) {
    return path[0] === 'careers' && /^(jobdetails|applyjob)$/i.test(path[1] ?? '') ? make('keka', u.hostname.split('.')[0], path[2]) : null
  }
  if (HOSTS.zoho_recruit.test(u.hostname)) return path[0] === 'jobs' ? make('zoho_recruit', u.hostname, path[2]) : null
  return null
}

/** True only when the page at `url` is surely the form of this one job. A Greenhouse form drawn
 *  inside a company's own page counts when the site and the job number are both the job's own. */
export function isPageOf(url: string, job: { id: string; applyUrl: string }): boolean {
  const key = keyFromUrl(url)
  if (key) return key === jobKey(job.id)
  const page = parse(url)
  const apply = parse(job.applyUrl)
  if (!page || !apply || systemOf(job.id) !== 'greenhouse' || page.hostname !== apply.hostname) return false
  return once(page, 'gh_jid') === job.id.split(':').pop()
}

/** Where the job's application form is. */
export function formUrl(job: { id: string; applyUrl: string }): string {
  const system = systemOf(job.id)
  const base = job.applyUrl.split(/[?#]/)[0].replace(/\/$/, '')
  if (system === 'lever' && !base.endsWith('/apply')) return `${base}/apply`
  if (system === 'ashby' && !base.endsWith('/application')) return `${base}/application`
  if (system === 'keka') return base.replace(/\/careers\/jobdetails\//i, '/careers/applyjob/')
  return job.applyUrl
}

/** The form on the hiring system's own address. A company may show its Greenhouse form inside its
 *  own site, which the helper may not open without a click; Greenhouse also serves it alone. */
export function ownFormUrl(job: { id: string; applyUrl: string }): string {
  if (keyFromUrl(job.applyUrl) || systemOf(job.id) !== 'greenhouse') return formUrl(job)
  const [, slug, id] = job.id.split(':')
  return `https://boards.greenhouse.io/embed/job_app?for=${encodeURIComponent(slug)}&token=${encodeURIComponent(id)}`
}
