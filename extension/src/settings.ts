import { fromProfile } from './details.ts'
import { byId, el } from './dom.ts'
import { fromCopy } from './copy.ts'
import { clear, dropPack, load, packs, save, saveSettings, settings } from './store.ts'
import type { DetailKey, Details } from './types.ts'

type Field = { key: DetailKey; label: string; hint?: string; type?: string; options?: string[] }
const SECTIONS: { title: string; fields: Field[] }[] = [
  { title: 'About you', fields: [
    { key: 'firstName', label: 'First name' },
    { key: 'lastName', label: 'Last name' },
    { key: 'preferredName', label: 'Preferred first name', hint: 'Only if it differs' },
    { key: 'email', label: 'Email', type: 'email' },
    { key: 'phone', label: 'Phone', type: 'tel', hint: 'With country code, like +91 98765 43210' },
    { key: 'city', label: 'City' },
    { key: 'state', label: 'State' },
    { key: 'country', label: 'Country' },
    { key: 'address', label: 'Street address', hint: 'Only if you want it filled' },
    { key: 'postalCode', label: 'PIN code' },
  ] },
  { title: 'Links', fields: [
    { key: 'linkedin', label: 'LinkedIn', type: 'url' },
    { key: 'github', label: 'GitHub', type: 'url' },
    { key: 'portfolio', label: 'Portfolio or website', type: 'url' },
  ] },
  { title: 'Education', fields: [
    { key: 'college', label: 'College' },
    { key: 'degree', label: 'Degree' },
    { key: 'fieldOfStudy', label: 'Field of study' },
    { key: 'eduStart', label: 'Course started', hint: 'Month and year, like “Aug 2022”' },
    { key: 'eduEnd', label: 'Course ends or ended', hint: 'Month and year, like “Jun 2026”' },
    { key: 'gradYear', label: 'Graduation year' },
    { key: 'cgpa', label: 'CGPA' },
  ] },
  { title: 'Work', fields: [
    { key: 'currentCompany', label: 'Current company', hint: 'Leave empty if you have none' },
    { key: 'currentTitle', label: 'Current job title' },
    { key: 'yearsExperience', label: 'Total years of experience' },
    { key: 'noticePeriod', label: 'Notice period', hint: 'Like “Immediate” or “30 days”' },
    { key: 'currentPay', label: 'Current pay' },
    { key: 'expectedPay', label: 'Expected pay', hint: 'Always marked “please check”' },
    { key: 'workCountries', label: 'Countries you can work in without a visa', hint: 'Like “India”. Separate with commas' },
    { key: 'skills', label: 'Skills you have really used', hint: 'Separate with commas. Used only for “Have you used …?” and always marked “please check”' },
    { key: 'heardFrom', label: 'Where you find jobs', hint: 'For “How did you hear about us?”, like “Company website”' },
    { key: 'relocate', label: 'Willing to move for a job?', options: ['Yes', 'No'] },
  ] },
]
const MAX_RESUME = 5 * 1024 * 1024
const status = byId('status')
let details: Details

function say(text: string): void {
  status.textContent = text
}

function drawDetails(): void {
  byId('details').replaceChildren(...SECTIONS.map((s) => {
    const grid = el('div', { class: 'grid' }, ...s.fields.map((f) => {
      const input = f.options ? el('select') : el('input', { type: f.type ?? 'text' })
      if (input instanceof HTMLSelectElement) {
        for (const o of ['', ...(f.options ?? [])]) input.append(new Option(o || 'Ask me each time', o))
      }
      input.id = f.key
      input.value = details[f.key]
      input.addEventListener('change', () => {
        details = { ...details, [f.key]: input.value.trim() }
        void save({ details }).then(() => say('Saved.'))
      })
      const label = el('label', { text: f.label })
      label.htmlFor = f.key
      return el('div', {}, label, input, f.hint ? el('small', { text: f.hint }) : null)
    }))
    return el('section', {}, el('h2', { text: s.title }), grid)
  }))
}

async function drawRest(): Promise<void> {
  const { resume, answers } = await load()
  byId('resume-now').textContent = resume ? `Now using: ${resume.name}` : 'No resume yet. A PDF works best.'
  const list = Object.entries(answers)
  byId('answers').replaceChildren(...(list.length
    ? list.map(([key, a]) => el('li', {},
      el('span', { class: 'label', text: a.question }), el('span', { class: 'value', text: a.answer }),
      el('button', { type: 'button', class: 'small', text: 'Delete', on: () => void forget(key) })))
    : [el('li', { class: 'note', text: 'None yet.' })]))
  const made = await packs()
  byId('packs').replaceChildren(...(made.length
    ? made.map((p) => el('li', {},
      el('span', {}, el('span', { class: 'label', text: `${p.title} at ${p.company}` }), el('span', { class: 'note', text: p.resume.name })),
      el('button', { type: 'button', class: 'small', text: 'Delete', on: () => void dropPack(p.id).then(drawRest) })))
    : [el('li', { class: 'note', text: 'None yet. Use “Tailor resume” on a job in JobScoop.' })]))
  byId<HTMLInputElement>('autoStart').checked = (await settings()).autoStart
}

async function forget(key: string): Promise<void> {
  const { answers } = await load()
  delete answers[key]
  await save({ answers })
  await drawRest()
}

const picked = (id: string, use: (f: File) => Promise<void>): void => {
  const input = byId<HTMLInputElement>(id)
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    if (!file) return
    use(file).catch((e: unknown) => say(`Could not read ${file.name}: ${e instanceof Error ? e.message : String(e)}`))
      .finally(() => { input.value = '' })
  })
}

picked('profile', async (file) => {
  const found = fromProfile(await file.text())
  let added = 0
  for (const [k, v] of Object.entries(found) as [DetailKey, string][]) {
    if (!details[k]) { details[k] = v; added++ }
  }
  await save({ details })
  drawDetails()
  say(`Added ${added} details from ${file.name}. Please fill in the empty boxes.`)
})

picked('resume', async (file) => {
  if (file.size > MAX_RESUME) throw new Error('it is larger than 5 MB')
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  await save({ resume: { name: file.name, type: file.type || 'application/pdf', base64: btoa(binary) } })
  await drawRest()
  say(`${file.name} is saved in this browser.`)
})

picked('import', async (file) => {
  if (file.size > MAX_RESUME) throw new Error('it is too large')
  const copy = fromCopy(await file.text())
  const now = await load()
  // Only empty boxes and new questions: nothing you wrote here is replaced.
  for (const [k, v] of Object.entries(copy.details) as [DetailKey, string][]) if (!details[k]) details[k] = v
  await save({ details, answers: { ...copy.answers, ...now.answers } })
  drawDetails()
  await drawRest()
  say(`Added the details and ${Object.keys(copy.answers).length} saved answers from ${file.name}. Choose your resume again.`)
})
byId<HTMLInputElement>('autoStart').addEventListener('change', (e) => void saveSettings({ autoStart: (e.target as HTMLInputElement).checked }).then(() => say('Saved.')))

byId('export').addEventListener('click', () => void load().then(({ details: d, answers }) => {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ details: d, answers }, null, 2)], { type: 'application/json' }))
  const a = el('a', { href: url })
  a.download = 'jobscoop-apply-helper.json'
  a.click()
  URL.revokeObjectURL(url)
}))
byId('delete').addEventListener('click', () => {
  if (!confirm('Delete your details, resumes and saved answers from this browser? This also deletes the list of jobs you applied to, which stops auto apply from sending one twice.')) return
  void clear().then(start).then(() => say('Everything is deleted.'))
})
byId('details').addEventListener('submit', (e) => e.preventDefault())

async function start(): Promise<void> {
  details = (await load()).details
  drawDetails()
  await drawRest()
}
void start()
