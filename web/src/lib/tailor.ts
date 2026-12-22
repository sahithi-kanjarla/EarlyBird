// Resume tailoring in the web app (PRD Phase 7).
// Local mode: `python -m pipeline serve` does the work (full JD, PDF, one-page check).
// Public mode, no key: tailorRules.ts picks, orders and trims the user's own bullets.
// Public mode, "bring your own key" (byok.ts): the browser calls an OpenAI-compatible provider
// with the user's key, then checks every line against the project bank (no new numbers
// or skills) and writes the .tex here. No PDF in this mode: open it in Overleaf.
import { useEffect, useState } from 'react'
import { RULES } from './rules'

export const LOCAL_API = 'http://127.0.0.1:8765'

export interface TailorResult {
  tex: string
  pdf_base64?: string | null
  pages?: number | null
  engine?: string | null
  compile_error?: string
  notes: string[]
  projects: string[]
  gaps: string[]
  cut?: string[]
  refused: string[]
  cover_letter: string
  email_subject: string
  email: string
  linkedin: string
  hook?: { text: string; source: string; url: string }
  mode: 'local' | 'byok' | 'rules'
}

export type LocalApi = { status: 'checking' } | { status: 'off' } | { status: 'on'; profile: string; engine: string | null; llm: boolean }

/** Is the local API running? Checked once, and again when the tab gets focus. */
export function useLocalApi(): LocalApi {
  const [state, setState] = useState<LocalApi>({ status: 'checking' })
  useEffect(() => {
    let live = true
    const check = () =>
      fetch(`${LOCAL_API}/api/health`, { signal: AbortSignal.timeout(1500) })
        .then((r) => r.json())
        .then((d) => live && setState({ status: 'on', profile: d.profile, engine: d.engine, llm: d.llm }))
        .catch(() => live && setState({ status: 'off' }))
    check()
    window.addEventListener('focus', check)
    return () => {
      live = false
      window.removeEventListener('focus', check)
    }
  }, [])
  return state
}

export async function tailorLocal(jobId: string): Promise<TailorResult> {
  const r = await fetch(`${LOCAL_API}/api/tailor`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ job_id: jobId }) })
  const data = await r.json()
  if (!r.ok) throw new Error(data.error ?? `HTTP ${r.status}`)
  return { ...data, mode: 'local' }
}

/** Open the .tex in a new Overleaf project (documented form POST to /docs). */
export function openInOverleaf(tex: string, name = 'resume.tex') {
  const form = document.createElement('form')
  form.method = 'POST'
  form.action = 'https://www.overleaf.com/docs'
  form.target = '_blank'
  for (const [k, v] of Object.entries({ encoded_snip: encodeURIComponent(tex), snip_name: name, engine: 'pdflatex' })) {
    const input = document.createElement('input')
    input.type = 'hidden'
    input.name = k
    input.value = v
    form.appendChild(input)
  }
  document.body.appendChild(form)
  form.submit()
  form.remove()
}

export function download(name: string, data: string | Blob, type = 'text/plain') {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function pdfBlob(base64: string): Blob {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  return new Blob([bytes], { type: 'application/pdf' })
}

// ---- Fact checks (same rules as pipeline/tailor/checks.py) ----

export const numbersIn = (text: string) => new Set((text.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, '')))
export const skillsIn = (text: string) => new Set(Object.entries(RULES.skills).filter(([, re]) => re.test(text)).map(([k]) => k))

/** What `text` claims that `source` doesn't hold: numbers and skills. */
export function invented(text: string, source: string): string[] {
  const nums = numbersIn(source)
  const skills = skillsIn(source)
  return [...[...numbersIn(text)].filter((n) => !nums.has(n)).map((n) => `number ${n}`), ...[...skillsIn(text)].filter((s) => !skills.has(s)).map((s) => `skill ${s}`)]
}

/** The owner's rule, on by default: no em or en dashes in prose. */
export function noDashes(text: string): string {
  return text
    .replace(/(\d)\s*[–—]\s*(\d)/g, '$1 to $2')
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/(\w) -- (\w)/g, '$1, $2')
}

// ---- LaTeX (same output as pipeline/tailor/latex.py) ----

const SPECIALS: Record<string, string> = { '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', $: '\\$', '#': '\\#', _: '\\_', '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' }

export function escapeTex(text: string): string {
  return text
    .replace(/[\\&%$#_{}~^]/g, (c) => SPECIALS[c])
    .replace(/₹/g, 'Rs.~')
    .replace(/\*\*(.+?)\*\*/g, '\\textbf{$1}')
}

/** Everything above the first \section* that starts a line, and the closing. */
export function splitTemplate(tex: string): [string, string] {
  const m = /^[ \t]*\\section\*/m.exec(tex)
  const end = tex.lastIndexOf('\\end{document}')
  if (!m || end < 0) throw new Error('The template needs a \\section* and \\end{document}.')
  return [tex.slice(0, m.index), tex.slice(end)]
}
