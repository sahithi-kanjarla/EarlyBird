// Fills live forms with made-up details and reports how much was filled. It cannot apply: every
// request that could send something is blocked, and a submit on the page fails the test.
// Usage: npm run test:live -- <job link> [...], or `greenhouse`, `lever`, `ashby` for some from the live feed.
import { open } from './chrome.mjs'

const FEED = 'https://sahithi-kanjarla.github.io/JobScoop/data/jobs.json'
const EACH = 5
let links = process.argv.slice(2)
if (!links.some((l) => l.startsWith('http'))) {
  const sources = links.length ? links : ['greenhouse', 'lever', 'ashby']
  links = []
  const { jobs } = await (await fetch(FEED)).json()
  for (const source of sources) {
    const seen = new Set()
    for (const j of jobs) {
      if (j.source !== source || seen.has(j.company_id) || seen.size >= EACH) continue
      seen.add(j.company_id)
      links.push(j.apply_url)
    }
  }
}
const formLink = (u) => {
  const url = u.split('?')[0].replace(/\/$/, '')
  if (/lever\.co/.test(u) && !url.endsWith('/apply')) return `${url}/apply`
  if (/ashbyhq\.com/.test(u) && !url.endsWith('/application')) return `${url}/application`
  if (/\.keka\.com/.test(u)) return url.replace('/jobdetails/', '/applyjob/')
  return u // a Zoho Recruit form shows only after a button, so it needs a person
}
const { context, panelFor, fill } = await open(links.filter((l) => !/greenhouse\.io|lever\.co|ashbyhq\.com/.test(l)).map((l) => `${new URL(l).origin}/*`))
const blocked = new Map()
// Ashby reads its forms and place names with POST; those reads are the only POSTs let through.
const READS = /ashbyhq\.com\/api\/non-user-graphql\?op=Api(JobPosting|Organization|JobBoard|AutocompleteGeoLocation)/
await context.route(/^https?:/, (r) => {
  const q = r.request()
  if (q.method() === 'GET' || q.method() === 'OPTIONS' || READS.test(q.url())) return r.continue()
  const name = `${q.method()} ${new URL(q.url()).host}${new URL(q.url()).search.match(/op=\w+/)?.[0] ?? ''}`
  blocked.set(name, (blocked.get(name) ?? 0) + 1)
  return r.abort()
})
await context.addInitScript(() => {
  window.addEventListener('submit', (e) => { e.preventDefault(); e.stopImmediatePropagation(); document.title = 'SUBMITTED' }, true)
})
let submitted = 0
let shot = 0
async function one(link) {
  const lines = []
  const page = await context.newPage()
  let panel
  try {
    await page.goto(formLink(link), { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForTimeout(6000)
    panel = await panelFor(page)
    const res = await fill(panel)
    if ((await page.title()) === 'SUBMITTED') submitted++
    const needed = res.rows.filter((r) => r.label.endsWith(' *'))
    const done = needed.filter((r) => r.group === 'Filled' || r.group === 'Please check')
    lines.push(`\n${page.url().slice(0, 110)}\n  ${needed.length ? `${done.length} of ${needed.length} required filled` : res.message}`)
    for (const r of res.rows) {
      if (process.env.ALL || r.group === 'Needs you' || r.note.startsWith('Could not')) lines.push(`    ${r.group} | ${r.label.slice(0, 90)} | ${r.value.slice(0, 50)} | ${r.note.slice(0, 80)}`)
    }
    if (process.env.SHOTS) await page.screenshot({ path: `test-results/live-${++shot}.png`, fullPage: true })
  } catch (e) {
    lines.push(`\n${link}\n  failed: ${String(e).slice(0, 160)}`)
  }
  console.log(lines.join('\n'))
  await panel?.close()
  await page.close()
}
let next = 0 // two at a time: more is too much for a laptop
await Promise.all([0, 1].map(async () => { while (next < links.length) await one(links[next++]) }))
await context.close()
console.log('\nBlocked:', Object.fromEntries(blocked), '\nSubmitted:', submitted)
if (submitted) process.exit(1)
