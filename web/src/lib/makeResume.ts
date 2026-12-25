// One job's tailored resume: the choices of tailorRules.ts or byok.ts, the user's own rules, and
// the real one-page PDF.
import { renderTex, tailorByok, type Bank, type BankEntry, type ByokSettings } from './byok'
import type { Header } from './resumeHeader'
import { resumePdf, type ResumePdf } from './resumePdf'
import { applyRules, bankFor, loadRules, NO_RULES, orderTex, type ResumeRules } from './resumeRules'
import type { TailorResult } from './tailor'
import { extrasFor, readJd, scorer, tailorRules } from './tailorRules'

export async function makeResume(job: { title: string; text: string }, bank: Bank, header: Header, r: TailorResult, rules: ResumeRules = NO_RULES): Promise<ResumePdf> {
  if (!r.content) throw new Error('This resume was not made in the browser.')
  const mine = bankFor(bank, rules)
  const jd = readJd(job.title, job.text, mine)
  const all = extrasFor(mine, jd, r.content)
  const best = new Map([...all.related, ...all.unrelated, ...all.jobs].map((x) => [x.entry.id, x.bullets]))
  const content = applyRules(mine, r.content, rules, (e: BankEntry) => best.get(e.id) ?? e.bullets.slice(0, 4))
  const more = extrasFor(mine, jd, content)
  const off = (s: ResumeRules['hide'][number]) => rules.hide.includes(s)
  if (off('achievements')) more.achievements = []
  if (off('skills')) more.skills = []
  if (off('experience')) more.jobs = []
  if (off('projects')) more.related = more.unrelated = []
  return resumePdf(mine, header, content, more, scorer(jd), rules)
}

export interface Tailored {
  result: TailorResult
  pdf: ResumePdf
}
/** Everything from job text to PDF, with the rules the user saved. */
export async function tailorFor(job: { title: string; company: string; text: string }, bank: Bank, template: string, header: Header, ai?: ByokSettings | null, rules = loadRules()): Promise<Tailored> {
  const mine = bankFor(bank, rules)
  if (!(mine.projects?.length || mine.experience?.length)) throw new Error('Your resume rules leave out every project and job. Allow at least one.')
  const result = ai ? await tailorByok(job, mine, template, ai) : tailorRules(job, mine, template)
  const pdf = await makeResume(job, bank, header, result, rules)
  if (template) result.tex = orderTex(renderTex(template, mine, pdf.content), rules)
  return { result, pdf }
}
