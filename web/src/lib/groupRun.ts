// From ticked jobs to filled forms: a resume for each, then the Apply Helper's own window.
// Used by the Jobs page and by "Apply to a group".
import { handOver } from './apply'
import { loadBank, loadTemplate } from './byok'
import { savedDescription } from './details'
import { MAX_GROUP, pausedCompanies, type Candidate } from './group'
import { sendGroup } from './helper'
import { tailorFor } from './makeResume'
import { jobCountry } from './places'
import { readPosting } from './postings'
import type { Profile } from './profile'
import { hasEmail, loadContact, resumeHeader } from './resumeHeader'
import type { ResumePdf } from './resumePdf'
import type { TrackerData } from './tracker'

export interface Made {
  c: Candidate
  text: string
  pdf: ResumePdf | null
  gaps: string[]
  problem: string
}

/** A resume for every job, in the user's own words. A job with a problem says which. */
export async function makeResumes(chosen: Candidate[], profile: Profile | null, show?: (made: Made[]) => void): Promise<Made[]> {
  const bank = loadBank()
  if (!bank) throw new Error('First add your resume on the Profile page.')
  const template = loadTemplate()
  const header = resumeHeader(template, bank, profile, loadContact())
  if (!hasEmail(header)) throw new Error('Your resume has no email yet. Open one job, press Tailor resume, and add it there.')
  const make = async (c: Candidate): Promise<Made> => {
    try {
      const p = await readPosting(c.job.id)
      if (p.state === 'closed') return { c, text: '', pdf: null, gaps: [], problem: 'This job is closed' }
      const text = p.state === 'open' ? p.text : await savedDescription(c.job)
      if (text.length < 200) return { c, text, pdf: null, gaps: [], problem: 'We could not read the full job description. Use Tailor resume on this job' }
      const t = await tailorFor({ title: c.job.title, company: c.company, text }, bank, template ?? '', header)
      return { c, text, pdf: t.pdf, gaps: t.result.gaps, problem: '' }
    } catch (e) {
      return { c, text: '', pdf: null, gaps: [], problem: (e as Error).message }
    }
  }
  const out: Made[] = []
  const jobs = chosen.slice(0, MAX_GROUP)
  // Three at a time: quick, and still polite to the companies' sites.
  for (let i = 0; i < jobs.length; i += 3) {
    out.push(...(await Promise.all(jobs.slice(i, i + 3).map(make))))
    show?.([...out])
  }
  return out
}

/** Put these jobs in the helper's window. It fills nothing until the user presses Start there. */
export async function openInHelper(ready: Made[], profile: Profile | null, tracker: TrackerData): Promise<void> {
  const who = resumeHeader(loadTemplate(), loadBank()!, profile, loadContact()).name
  for (const m of ready) {
    const { job } = m.c
    const { how } = await handOver({ job: { id: job.id, title: job.title, company: m.c.company, applyUrl: job.apply_url, country: jobCountry(job.locations) }, description: m.text, pdf: m.pdf!.bytes, name: who, letter: '', text: m.pdf!.text })
    if (how === 'no helper') throw new Error('The Apply Helper is not in this browser, or needs an update.')
    if (how === 'not supported') throw new Error(`The helper cannot open the form for ${job.title} at ${m.c.company}. Untick it.`)
  }
  if (!(await sendGroup({ jobs: ready.map((m) => ({ id: m.c.job.id, score: m.c.score })), paused: pausedCompanies(tracker).slice(0, 500) }))) throw new Error('The Apply Helper did not answer.')
}
