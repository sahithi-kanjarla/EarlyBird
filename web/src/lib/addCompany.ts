// "Add a company": check a pasted link here, then hand it to a GitHub issue that a workflow
// checks and answers (.github/workflows/add-company.yml, pipeline/intake.py).
import { board, type IndexRow } from './posts'

export const REPO = (import.meta.env.VITE_REPO as string | undefined) ?? 'sahithi-kanjarla/JobScoop'

/** Sites that are not a company's own (the workflow has the full list and checks again). */
const NOT_OWN =
  /(^|\.)(linkedin|naukri|indeed|glassdoor|wellfound|angel|instahyre|cutshort|foundit|internshala|hirist|iimjobs|shine|monster|ycombinator|workatastartup|facebook|instagram|twitter|x|youtube|google|github|medium|notion)\.(com|co|in|io|tech|so|site|co\.in)$/i

export type LinkCheck = { ok: true; url: string; host: string } | { ok: false; why: string }

export function checkCompanyLink(input: string): LinkCheck {
  const text = input.trim()
  if (!text) return { ok: false, why: 'Paste the company’s website or careers link.' }
  let u: URL
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`)
  } catch {
    return { ok: false, why: 'That is not a web address. It should look like https://acme.com/careers.' }
  }
  const host = u.hostname.replace(/^www\./, '').toLowerCase()
  if (!/^https?:$/.test(u.protocol) || u.port || u.username || !/^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(host)) {
    return { ok: false, why: 'That is not the address of a public website.' }
  }
  if (NOT_OWN.test(host)) return { ok: false, why: `${host} is not the company’s own site. Look for a “Careers” link on the company’s website and paste that.` }
  return { ok: true, url: `https://${u.hostname}${u.pathname === '/' ? '' : u.pathname}`, host }
}

/** The company, when we check it already: by its job board, else by its website. */
export function alreadyChecked(link: string, host: string, index: IndexRow[]): IndexRow | undefined {
  const b = board(link)
  if (b) return index.find((r) => r[2] === b.ats && r[3].toLowerCase() === b.slug)
  return index.find((r) => host === r[0] || host.endsWith(`.${r[0]}`))
}

/** GitHub's new-issue page with the form filled in. Nothing is sent until the user submits it there. */
export function issueUrl(link: string, name: string): string {
  const company = name.trim().slice(0, 60)
  const p = new URLSearchParams({ template: 'add-company.yml', title: `Add company: ${company || new URL(link).hostname}`, link, company })
  return `https://github.com/${REPO}/issues/new?${p}`
}
