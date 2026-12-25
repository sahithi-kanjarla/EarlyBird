import { isPageOf, keyFromUrl } from '../../shared/job.ts'
import type { AppRecord, FileCopy, JobPack } from '../../shared/messages.ts'
import type { Resume, Row } from './types.ts'

/** What the last fill was about: enough to say later what was sent. Kept in memory only
 *  (`chrome.storage.session`) until the user says they applied. */
export interface Sent {
  id: string
  title: string
  company: string
  applyUrl: string
  tailored: boolean
  /** Our file was on the form when last seen; the user may have attached another one. */
  resumeSent: boolean
  letterSent: boolean
  /** The very files the form was filled with. JobScoop may make another resume for this job later. */
  pack: JobPack | null
  /** Tells the common resume from another one with the same name. */
  commonSize: number
  answers: { question: string; answer: string }[]
}

// oxlint-disable-next-line no-control-regex
const tidy = (s: string, max: number): string => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, max)

/** "Acme" from "lever:acme:123": the best we know when the job did not come from JobScoop. */
export const slugOf = (key: string): string => key.split(':')[1] ?? ''

/** The answers on the form now. Personal and legal answers are never copied, only named. */
export function sentFrom(where: { url: string; title: string }, pack: JobPack | null, common: Resume | null, rows: Row[]): Sent | null {
  const id = pack?.id ?? keyFromUrl(where.url)
  if (!id) return null
  const ours = pack?.resume ?? common
  const holds = (name: string): boolean => rows.some((r) => r.kind === 'file' && r.value.includes(name))
  return {
    id,
    title: tidy(pack?.title ?? where.title, 300) || 'Application',
    company: tidy(pack?.company ?? slugOf(id), 200) || 'Company',
    applyUrl: pack?.applyUrl ?? where.url.split('#')[0],
    tailored: !!pack && !!ours && holds(ours.name),
    resumeSent: !!ours && holds(ours.name),
    pack,
    commonSize: common?.base64.length ?? 0,
    letterSent: !!pack?.letter && (holds(pack.letter.file.name) || rows.some((r) => r.value === tidy(pack.letter!.text.replace(/\s+/g, ' '), 10_000))),
    answers: rows.filter((r) => r.kind !== 'file').slice(0, 200).map((r) => ({
      question: tidy(r.label, 2000) || 'Question',
      answer: r.status === 'yours' ? 'Answered by you on the form. No copy is kept.' : tidy(r.value, 10_000),
    })),
  }
}

/** True while the page is still the form that was filled: nothing of another job may be taken. */
export function sameForm(url: string, where: { url: string; key: string | null }, pack: JobPack | null): boolean {
  if (pack) return isPageOf(url, pack)
  return where.key ? keyFromUrl(url) === where.key : url.split('#')[0] === where.url.split('#')[0]
}

const safeName = (r: Resume): FileCopy => ({ name: r.name.replace(/[\\/:*?"<>|\n\r\t]/g, ' '), type: r.type, base64: r.base64 })

export function toRecord(s: Sent, now: Date, common: Resume | null = null): AppRecord {
  const { pack } = s
  return {
    id: s.id, title: s.title, company: s.company, applyUrl: s.applyUrl,
    description: pack?.description ?? '',
    resume: !s.resumeSent ? null : s.tailored ? (pack?.resume ?? null) : common && common.base64.length === s.commonSize ? safeName(common) : null,
    letter: s.letterSent ? (pack?.letter?.text ?? '') : '',
    answers: s.answers,
    tailored: s.tailored,
    appliedAt: now.toISOString(),
  }
}
