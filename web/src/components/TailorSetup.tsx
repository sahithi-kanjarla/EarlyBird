import { Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { clearBank, loadBank, loadTemplate, saveTemplate } from '../lib/byok'

/** The imported files that tailoring uses, and how to take them away again. */
export function TailorSetup() {
  const [have, setHave] = useState(() => ({ bank: !!loadBank(), template: !!loadTemplate() }))
  useEffect(() => {
    const reload = () => setHave({ bank: !!loadBank(), template: !!loadTemplate() })
    window.addEventListener('jobscoop:tailor-files', reload)
    return () => window.removeEventListener('jobscoop:tailor-files', reload)
  }, [])
  const remove = (what: string, how: () => void) => {
    if (!confirm(`Remove ${what}?`)) return
    how()
    window.dispatchEvent(new Event('jobscoop:tailor-files'))
  }
  if (!have.bank && !have.template) return null
  const btn = 'inline-flex min-h-9 items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink'
  return (
    <div className="flex flex-wrap gap-x-5 border-t border-line px-5 py-3">
      {have.bank && (
        <button type="button" className={btn} onClick={() => remove('your projects, jobs and skills', clearBank)}>
          <Trash2 className="size-3.5" aria-hidden /> Remove my resume facts
        </button>
      )}
      {have.template && (
        <button type="button" className={btn} onClick={() => remove('your resume layout', () => saveTemplate(null))}>
          <Trash2 className="size-3.5" aria-hidden /> Remove my resume layout
        </button>
      )}
    </div>
  )
}
