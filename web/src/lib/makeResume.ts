// One job's tailored resume as a PDF, from the choices tailorRules.ts or byok.ts made.
import type { Bank } from './byok'
import type { Header } from './resumeHeader'
import { resumePdf, type ResumePdf } from './resumePdf'
import type { TailorResult } from './tailor'
import { extrasFor, readJd, scorer } from './tailorRules'

export async function makeResume(job: { title: string; text: string }, bank: Bank, header: Header, r: TailorResult): Promise<ResumePdf> {
  if (!r.content) throw new Error('This resume was not made in the browser.')
  const jd = readJd(job.title, job.text, bank)
  return resumePdf(bank, header, r.content, extrasFor(bank, jd, r.content), scorer(jd))
}
