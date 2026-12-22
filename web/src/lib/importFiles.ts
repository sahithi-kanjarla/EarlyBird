// "Drop your files here": tells profile.yaml, projects.yaml and the resume template apart
// by what is in them, so the three can be imported together, under any file name.
import { importBank, saveTemplate, type Bank } from './byok'
import { parseProfileYaml, type Profile } from './profile'
import { splitTemplate } from './tailor'

export interface Imported {
  profile?: Profile
  bank?: Bank
  template?: string
  notes: string[]
}

export async function importText(name: string, text: string): Promise<Imported> {
  if (/\.tex$/i.test(name) || /\\documentclass/.test(text)) {
    splitTemplate(text) // throws when it can't be used
    if (!/\\newcommand\{\\entry\}/.test(text) || !/\\newcommand\{\\link\}/.test(text)) throw new Error('The template must define \\entry and \\link, as in profile.example/resume-template.tex.')
    saveTemplate(text)
    return { template: text, notes: ['resume template'] }
  }
  const { parse } = await import('yaml')
  const data = parse(text) as Record<string, unknown> | null
  const isBank = Array.isArray(data?.projects) || Array.isArray(data?.summaries) || Array.isArray(data?.achievements)
  if (isBank) {
    const bank = await importBank(text)
    return { bank, notes: [`${(bank.projects ?? []).length} projects and ${(bank.experience ?? []).length} jobs`] }
  }
  const { profile, notes } = await parseProfileYaml(text)
  return { profile, notes: [`${profile.name ? `${profile.name}'s` : 'your'} preferences${notes.length ? ` (${notes.join('; ')})` : ''}`] }
}

/** Import several files; a bad one is reported and does not stop the others. */
export async function importFiles(files: { name: string; text: () => Promise<string> }[]): Promise<{ got: Imported; errors: string[] }> {
  const got: Imported = { notes: [] }
  const errors: string[] = []
  for (const f of files) {
    try {
      const one = await importText(f.name, await f.text())
      Object.assign(got, one, { notes: [...got.notes, ...one.notes] })
    } catch (e) {
      errors.push(`${f.name}: ${(e as Error).message}`)
    }
  }
  return { got, errors }
}
