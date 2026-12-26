import { Loader2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { draftForm, watchedForms, type DraftState } from '../lib/autoDrafts'

const answers = (n: number) => `${n} ${n === 1 ? 'answer' : 'answers'}`
const questions = (n: number) => `${n} written ${n === 1 ? 'question' : 'questions'}`

/** Writes the open questions of forms the user just opened, and says so in one small bar. */
export function AutoDrafts() {
  const [now, setNow] = useState<DraftState | null>(null)
  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const tried = new Set<string>()
    const look = async () => {
      for (const id of watchedForms()) if (!stopped) await draftForm(id, tried, (s) => !stopped && setNow(s)).catch((e: Error) => console.warn('Drafts:', e.message))
      if (!stopped) timer = setTimeout(() => void look(), 2500)
    }
    void look()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [])
  if (!now) return null
  const at = now.company ? ` for ${now.company}` : ''
  const text = {
    writing: `Writing ${answers(now.count)}${at}…`,
    done: `${answers(now.count)} written on the form${at}, marked yellow. Read them before you submit.`,
    setup: `The form${at} has ${questions(now.count)}. Turn on AI and we write them on the form.`,
    you: `${questions(now.count)}${at} ${now.count === 1 ? 'needs' : 'need'} your own words. Your profile does not say enough.`,
    error: `Could not write the answers${at}. ${now.error ?? ''}`,
  }[now.kind]
  const link = now.kind === 'setup' ? { href: '#/profile?ai', label: 'Turn on' } : now.kind === 'you' || now.kind === 'error' ? { href: `#/tracker?answers=${encodeURIComponent(now.id)}`, label: 'Write' } : null
  return (
    <div role="status" className="fixed inset-x-3 bottom-20 z-50 mx-auto flex max-w-md sm:right-4 sm:left-auto sm:mx-0 items-center gap-3 rounded-xl border border-line bg-surface p-3 text-[13px] text-ink-2 shadow-pop">
      {now.kind === 'writing' && <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden />}
      <span className="flex-1">{text}</span>
      {link && (
        <a href={link.href} className="shrink-0 font-semibold text-ink underline underline-offset-2">
          {link.label}
        </a>
      )}
      {now.kind !== 'writing' && (
        <button type="button" aria-label="Hide" onClick={() => setNow(null)} className="grid size-8 place-items-center">
          <X className="size-4" aria-hidden />
        </button>
      )}
    </div>
  )
}
