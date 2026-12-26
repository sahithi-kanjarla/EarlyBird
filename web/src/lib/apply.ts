// "Use this resume": keep it with the job, hand it to the Apply Helper for that one job, and
// say where the form is. Also used for the group in auto apply.
import { formUrl, systemOf } from '../../../shared/job'
import { checkPack, type Country, type JobPack } from '../../../shared/messages'
import { watchForm } from './autoDrafts'
import { loadBank, loadTemplate } from './byok'
import { findHelper, HelperError, sendDetails, sendJob } from './helper'
import { helperDetails } from './helperDetails'
import { loadStoredProfile } from './profile'
import { loadContact, resumeHeader } from './resumeHeader'
import { letterPdf, toBase64 } from './resumePdf'
import { putMade } from './vault'

export interface Ready {
  job: { id: string; title: string; company: string; applyUrl: string; country?: Country }
  description: string
  pdf: Uint8Array
  /** The person's name, for the file name. */
  name: string
  /** '' = send no letter. */
  letter: string
  /** The words of the resume, kept when the file is removed later. */
  text?: string
}
export type HandOver = 'sent' | 'no helper' | 'not supported'

/** "Asha Example - Acme - Resume.pdf", with nothing a file system or form would refuse. */
export function fileName(name: string, company: string, what: 'Resume' | 'Cover letter'): string {
  const safe = (s: string) => s.normalize('NFKD').replace(/[^\p{L}\p{N} .&-]+/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60)
  return `${[safe(name), safe(company), what].filter(Boolean).join(' - ')}.pdf`
}

/** A letter still holding "[hook: ...]" is a draft: it must not be sent. */
export const letterReady = (text: string) => !!text.trim() && !/\[[^\]]*\]/.test(text)

export async function buildPack(r: Ready, now: Date): Promise<JobPack> {
  if (r.letter && !letterReady(r.letter)) throw new Error('Fill in the [brackets] in your cover letter first, or leave the letter out.')
  const file = (name: string, bytes: Uint8Array) => ({ name, type: 'application/pdf', base64: toBase64(bytes) })
  const tidy = (s: string, max: number) =>
    // oxlint-disable-next-line no-control-regex
    s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').slice(0, max)
  return {
    id: r.job.id,
    title: tidy(r.job.title, 300),
    company: tidy(r.job.company, 200),
    applyUrl: r.job.applyUrl,
    country: r.job.country ?? '',
    description: tidy(r.description, 60_000),
    resume: file(fileName(r.name, r.job.company, 'Resume'), r.pdf),
    letter: r.letter ? { text: r.letter, file: file(fileName(r.name, r.job.company, 'Cover letter'), await letterPdf(r.name, r.letter)) } : null,
    madeAt: now.toISOString(),
  }
}

const saved = (pack: JobPack, text: string | undefined, state: 'made' | 'ready') => {
  const { letter, madeAt, country: _country, ...rest } = pack
  return { ...rest, letter: letter?.text ?? '', answers: [], tailored: true, appliedAt: madeAt, updatedAt: madeAt, state, ...(text && { resumeText: text }) }
}

/** Keep the resume (and letter) without applying: nothing opens and nothing is marked. A letter
 *  that still has [brackets] is kept as a draft. Found again in the Tracker, under "Resumes you made". */
export async function keepOnly(r: Ready, now = new Date()): Promise<JobPack> {
  const draft = r.letter
  const pack = await buildPack({ ...r, letter: letterReady(draft) ? draft : '' }, now)
  await putMade({ ...saved(pack, r.text, 'made'), letter: draft })
  return pack
}

/** Fill the helper's empty boxes from the profile. An older helper does not know this: no harm. */
async function shareDetails() {
  const bank = loadBank()
  if (!bank) return
  const profile = loadStoredProfile()
  const details = helperDetails(bank, profile, resumeHeader(loadTemplate(), bank, profile, loadContact()))
  if (Object.keys(details).length) await sendDetails(details).catch(() => false)
}

export async function handOver(r: Ready, now = new Date()): Promise<{ how: HandOver; form: string }> {
  const pack = await buildPack(r, now)
  await putMade(saved(pack, r.text, 'ready'))
  const form = formUrl(r.job)
  if (!systemOf(r.job.id)) return { how: 'not supported', form }
  try {
    checkPack(pack)
  } catch {
    return { how: 'not supported', form } // for example a form on an address we can't tie to this job
  }
  if (!(await findHelper())) return { how: 'no helper', form }
  await shareDetails()
  if (!(await sendJob(pack))) throw new HelperError('The Apply Helper did not answer. Please try again.')
  watchForm(pack.id)
  return { how: 'sent', form }
}
