// The whole flow in a real browser: the built web app, the built extension, made-up data and the
// practice application page. Needs `npm run build` in web/ first. No request leaves this machine.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { open } from './chrome.mjs'

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url))
const SITE = 'https://sahithi-kanjarla.github.io/JobScoop/'
const WEB = at('../web/dist/')
const SHOTS = at('test-results/')
assert.ok(existsSync(`${WEB}index.html`), 'run `npm run build` in web/ first')
mkdirSync(SHOTS, { recursive: true })
const practice = readFileSync(at('tests/practice-apply.html'), 'utf8')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const JD = `Build the realtime editor.\n${'You will work with a small team on tools that people use together every day. '.repeat(12)}\n\nRequirements\nReact, TypeScript, Node.js, WebSockets\n2+ years of experience`
let gone = false
const { context, worker, id, panelFor, fill } = await open([], { offline: true })
context.setDefaultTimeout(8000)
const strays = []
await context.route(/^https?:/, (r) => {
  const url = new URL(r.request().url())
  const send = (contentType, body, status = 200) => r.fulfill({ status, contentType, body, headers: { 'access-control-allow-origin': '*' } })
  if (r.request().method() !== 'GET') return strays.push(`${r.request().method()} ${url}`), r.abort()
  if (url.href.startsWith(SITE)) {
    const file = WEB + (url.pathname.slice('/JobScoop/'.length) || 'index.html')
    // No feed in the build: the app then shows its own made-up sample jobs.
    if (url.pathname.includes('/data/') || !existsSync(file)) return send('text/plain', 'missing', 404)
    return send(TYPES[extname(file)] ?? 'application/octet-stream', readFileSync(file))
  }
  if (url.origin === new URL(SITE).origin) return send('text/html', '<h1>Another project on the same site</h1>')
  if (url.host === 'api.lever.co') return gone ? send('application/json', '{"ok":false}', 404) : send('application/json', JSON.stringify({ descriptionPlain: JD, lists: [], additionalPlain: '' }))
  if (['jobs.lever.co', 'job-boards.greenhouse.io', 'jobs.ashbyhq.com'].includes(url.host)) return send('text/html; charset=utf-8', practice)
  if (url.host !== '127.0.0.1:8765') strays.push(`GET ${url}`) // the app asks if the local tailor API runs
  return r.abort()
})
const errors = []
context.on('weberror', (e) => errors.push(String(e.error())))
const shot = (page, name, fullPage = false) => page.screenshot({ path: `${SHOTS}${name}.png`, fullPage })
/** Nothing on the page may be wider than the screen. */
const noSideScroll = async (page, what) => {
  const wide = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('[role="dialog"], [role="dialog"] div')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible').map((e) => e.className?.slice?.(0, 60)))
  assert.deepEqual(wide, [], `${what}: something is wider than the screen`)
}
const get = (res, label) => res.rows.find((r) => r.label.replace(' *', '') === label) ?? assert.fail(`no "${label}" in ${JSON.stringify(res)}`)
const LEVER = 'https://jobs.lever.co/quillmark/f9ebdacc-0cb1-e29c-658c-da1495e60af5'
const JOB = 'lever:quillmark:f9ebdacc-0cb1-e29c-658c-da1495e60af5'
const receivedBy = (page) => page.evaluate(() => window.received)

try {
  const site = await context.newPage()
  await site.goto(`${SITE}#/profile`)
  await site.locator('input[type="file"][accept*=".tex"], input[type="file"][multiple]').first().setInputFiles(['profile.yaml', 'projects.yaml', 'resume-template.tex'].map((f) => at(`../profile.example/${f}`)))
  await site.getByText(/Imported .*projects/).waitFor({ state: 'attached' })

  // ---- Tailor and apply ----
  await site.goto(`${SITE}#/jobs?hours=720`)
  await site.getByRole('button', { name: 'Show all' }).first().click({ timeout: 2000 }).catch(() => undefined)
  await site.getByText('Software Engineer, Realtime Collaboration').first().click()
  await site.waitForTimeout(400)
  await shot(site, '1-job')
  await site.getByRole('button', { name: 'Tailor resume' }).click()
  await site.getByRole('button', { name: 'Use this resume' }).waitFor()
  await site.getByText('WebSockets', { exact: true }).waitFor().catch(() => undefined)
  await shot(site, '2-review')
  // ---- My rules: switches, and the page follows ----
  await site.getByText('My resume rules').click()
  await site.getByLabel('Use PlantCam').selectOption('never')
  await site.getByLabel('Use TaskBoard').selectOption('always')
  await site.getByRole('button', { name: 'Move Projects up' }).click()
  await noSideScroll(site, 'rules')
  await shot(site, '2b-rules')
  await site.getByRole('button', { name: 'Save rules' }).click()
  await site.getByRole('button', { name: 'Use this resume' }).waitFor()
  await site.getByText(/Not used for this job/).click()
  await site.locator('details', { hasText: 'Not used for this job' }).getByRole('heading', { name: 'PlantCam' }).waitFor()

  // ---- Tailor only: a download, and nothing else happens ----
  const tabs = context.pages().length
  const [saved] = await Promise.all([site.waitForEvent('download'), site.getByRole('button', { name: 'Just download' }).click()])
  await saved.saveAs(`${SHOTS}resume.pdf`)
  await site.getByText(/Nothing was marked as applied/).waitFor()
  await site.waitForTimeout(500)
  assert.equal(context.pages().length, tabs, 'no application page opens')
  assert.ok(!Object.keys(await worker.evaluate(() => chrome.storage.local.get(null))).some((k) => k.startsWith('pack:')), 'nothing goes to the helper')
  const other_ = await context.newPage()
  await other_.goto(`${SITE}#/tracker`)
  await other_.getByRole('heading', { name: 'Resumes you made' }).waitFor()
  await other_.getByRole('button', { name: 'Resume', exact: true }).waitFor()
  assert.equal(await other_.getByRole('heading', { name: /^Applied/ }).count(), 0)
  for (const [w, n] of [[390, 'phone'], [1100, 'desktop']]) {
    await other_.setViewportSize({ width: w, height: 844 })
    await other_.waitForTimeout(200)
    await noSideScroll(other_, `tracker ${n}`)
    await shot(other_, `made-${n}`, true)
  }
  await other_.setViewportSize({ width: 390, height: 844 })
  await other_.goto(`${SITE}#/group`)
  await other_.getByText('Favourite companies').waitFor()
  await noSideScroll(other_, 'group phone')
  await shot(other_, 'group-phone', true)
  await other_.close()
  await site.setViewportSize({ width: 390, height: 844 })
  await noSideScroll(site, 'panel phone')
  await shot(site, 'tailor-phone')
  await site.setViewportSize({ width: 1100, height: 900 })
  await site.getByRole('tab', { name: 'Cover letter' }).click()
  assert.ok(await site.getByLabel('Use this letter if the form asks for one').isDisabled(), 'a letter with [brackets] cannot be sent')
  await site.getByLabel('Cover letter', { exact: true }).fill('Dear team,\n\nI build web apps and would like to help.\n\nAlex')
  await site.getByLabel('Use this letter if the form asks for one').check()
  const [formPage] = await Promise.all([context.waitForEvent('page'), site.getByRole('button', { name: 'Use this resume' }).click()])
  await formPage.waitForLoadState()
  assert.equal(formPage.url(), `${LEVER}/apply`)
  await site.getByText('Your resume is ready for this job').waitFor()
  await shot(site, '3-ready')

  // ---- Fill this form: this job's resume, never sent by itself ----
  const panel = await panelFor(formPage)
  await panel.getByText('Resume made for this job').waitFor()
  let res = await fill(panel)
  const resume = 'Alex Example - Quillmark - Resume.pdf'
  assert.deepEqual([get(res, 'Resume/CV').group, get(res, 'Resume/CV').value], ['Filled', resume])
  assert.equal(get(res, 'Cover Letter').value, 'Alex Example - Quillmark - Cover letter.pdf')
  assert.equal(get(res, 'Do you have a disability?').group, 'Only you can answer')
  assert.equal(get(res, 'How did you hear about us?').group, 'Needs you')
  assert.deepEqual(await receivedBy(formPage), [])
  await formPage.bringToFront()
  await shot(formPage, '4-form', true)
  await shot(panel, '5-panel', true)

  // ---- A written question: written and approved in the web app, then filled ----
  const [ask] = await Promise.all([context.waitForEvent('page'), panel.getByRole('button', { name: /^Write .* in JobScoop$/ }).click()])
  await ask.getByLabel('Why do you want to work here?').fill('I built a storefront in React and like tools people use together.')
  assert.ok(await ask.getByRole('button', { name: /approved/ }).isDisabled(), 'nothing is used before it is approved')
  await ask.getByLabel('I read this and it is true').check()
  await shot(ask, '6-questions')
  await ask.getByRole('button', { name: /approved/ }).click()
  await ask.getByText(/^Sent\./).waitFor()
  await ask.close()
  res = await fill(panel)
  assert.equal(get(res, 'Why do you want to work here?').group, 'Filled')
  assert.match(await formPage.inputValue('#why'), /storefront/)

  // ---- The user answers the rest, submits, and marks it applied ----
  await formPage.fill('#heard', 'JobScoop')
  await formPage.check('input[name="disabled"][value="no"]')
  await panel.waitForTimeout(1600)
  assert.deepEqual(await receivedBy(formPage), [], 'the helper never submits')
  await formPage.click('button[type="submit"]')
  await formPage.getByText('Thank you for applying!').waitFor()
  const [got] = await receivedBy(formPage)
  assert.deepEqual([got.first, got.cv, got.heard], ['Asha', resume, 'JobScoop'])
  assert.ok(got.bytes > 2000)
  await panel.getByRole('button', { name: 'Yes, mark as applied' }).click()
  await panel.getByText(/^Saved: the resume/).waitFor()
  await site.goto(`${SITE}#/tracker`)
  await site.reload()
  await site.getByText('What you sent').click()
  await site.getByText(/Your answers/).click()
  await site.getByText('Answered by you on the form. No copy is kept.').first().waitFor()
  await site.getByRole('button', { name: resume }).waitFor()
  await site.getByText('Job description', { exact: true }).click()
  await site.getByText('Build the realtime editor.').waitFor()
  await shot(site, '7-tracker', true)
  const left = await worker.evaluate(() => chrome.storage.local.get(null))
  assert.ok(!Object.keys(left).some((k) => /^(record|pack|open|approved):/.test(k)), 'the helper clears what the web app now has')

  // ---- Export, wipe, import: the files come back; no AI key and no profile in the file ----
  const [file] = await Promise.all([site.waitForEvent('download'), site.getByRole('button', { name: 'Export' }).click()])
  const path = `${SHOTS}tracker.json`
  await file.saveAs(path)
  const exported = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(exported.applications.length, 1)
  assert.ok(exported.applications[0].resume.base64.startsWith('JVBERi0') && !/apiKey|byok/.test(JSON.stringify(exported)))
  await site.evaluate(() => { localStorage.removeItem('jobscoop:tracker'); return new Promise((ok) => { indexedDB.deleteDatabase('jobscoop').onsuccess = ok }) })
  await site.evaluate(() => window.addEventListener('beforeunload', () => localStorage.removeItem('jobscoop:tracker')))
  await site.reload()
  await site.getByLabel('Import tracker').setInputFiles(path)
  await site.getByText('Imported 1 items.').waitFor()
  await site.getByText('What you sent').click()
  await site.getByRole('button', { name: resume }).waitFor()

  // ---- A job that closed is marked, and its copy still opens ----
  gone = true
  await site.evaluate(() => {
    const t = JSON.parse(localStorage.getItem('jobscoop:tracker'))
    const it = Object.values(t.items)[0]
    const id = 'lever:goneco:11111111-2222-3333-4444-555555555555'
    t.items[id] = { ...it, id, title: 'Closed Job' }
    window.addEventListener('beforeunload', () => localStorage.setItem('jobscoop:tracker', JSON.stringify(t)))
  })
  await site.reload()
  await site.getByText('Job closed').waitFor()
  await shot(site, '8-closed', true)
  gone = false

  await panel.close()
  await formPage.close()
  // ---- Another job never gets that resume; the common one is used ----
  await worker.evaluate(async (job) => {
    const b64 = btoa('%PDF-1.4 made for one job'.padEnd(27))
    await chrome.storage.local.set({ [`pack:${job}`]: { id: job, title: 'T', company: 'Quillmark', applyUrl: 'https://jobs.lever.co/quillmark/f9ebdacc-0cb1-e29c-658c-da1495e60af5', description: '', resume: { name: 'only-quillmark.pdf', type: 'application/pdf', base64: b64 }, letter: null, madeAt: new Date().toISOString() } })
  }, JOB)
  for (const [url, name] of [
    ['https://jobs.lever.co/quillmark/86734721-4cdd-2055-930d-6eaf14f4733f/apply', 'Asha Example.pdf'],
    ['https://job-boards.greenhouse.io/monsoonlabs/jobs/4297975', 'Asha Example.pdf'],
    [`${LEVER}/apply`, 'only-quillmark.pdf'],
  ]) {
    const page = await context.newPage()
    await page.goto(url)
    const p = await panelFor(page)
    assert.equal(get(await fill(p), 'Resume/CV').value, name, url)
    assert.equal(await p.getByText('Resume made for this job').count(), name === 'only-quillmark.pdf' ? 1 : 0)
    await p.close()
    await page.close()
  }

  // ---- Login: name, email and phone only, then it waits and goes on ----
  {
    const page = await context.newPage()
    await page.goto('https://jobs.ashbyhq.com/kitepay/f28c105d-1fb1-7c23-90c1-92cfd3ac94af/application#login')
    const p = await panelFor(page)
    await page.fill('#pw', 'typed-by-the-user')
    await p.click('#fill')
    await p.getByText(/wants you to log in first/).waitFor()
    assert.deepEqual(await page.evaluate(() => ['name', 'mail', 'tel', 'pw', 'code'].map((i) => document.getElementById(i).value)), ['Asha Example', 'asha@example.com', '+919000000000', 'typed-by-the-user', ''])
    assert.deepEqual(await page.evaluate(() => [document.getElementById('terms').checked, window.accounts]), [false, 0])
    assert.ok(!/typed-by-the-user/.test(await p.content() + JSON.stringify(await worker.evaluate(async () => [await chrome.storage.local.get(null), await chrome.storage.session.get(null)]))), 'the password is never read')
    await shot(page, '9-login')
    await shot(p, '9-login-panel')
    await page.click('#account button')
    await p.getByText(/required questions/).waitFor({ timeout: 8000 })
    assert.equal(await page.inputValue('#first'), 'Asha')
  }

  // ---- Only the JobScoop page may talk to the helper ----
  const say = (page, message) => page.evaluate(([to, m]) => new Promise((ok) => {
    if (!globalThis.chrome?.runtime?.sendMessage) return ok('no channel')
    chrome.runtime.sendMessage(to, m, (r) => ok(chrome.runtime.lastError ? 'no channel' : r))
  }), [id, message])
  const other = await context.newPage()
  await other.goto('https://sahithi-kanjarla.github.io/another-project/')
  assert.equal(await say(other, { v: 1, type: 'hello' }), 'no channel')
  await other.goto(`${LEVER}/apply`)
  assert.equal(await say(other, { v: 1, type: 'records' }), 'no channel')
  assert.equal((await say(site, { v: 1, type: 'hello' })).ok, true)
  for (const bad of [{ v: 1, type: 'details' }, { v: 1, type: 'records', extra: 1 }, { v: 2, type: 'hello' }, null, 'hello', { v: 1, type: 'job', job: {} }]) assert.equal((await say(site, bad)).ok, false, JSON.stringify(bad))
  // The JobScoop page inside a frame of another page of the same site is refused too.
  await other.goto('https://sahithi-kanjarla.github.io/another-project/')
  await other.evaluate((u) => new Promise((ok) => { const f = document.createElement('iframe'); f.onload = ok; f.src = u; document.body.append(f) }), SITE)
  const framed = await say(other.frames()[1], { v: 1, type: 'records' })
  assert.ok(framed === 'no channel' || framed.ok === false, JSON.stringify(framed))

  assert.deepEqual(strays, [], 'nothing may be sent anywhere')
  assert.deepEqual(errors, [], 'no errors on any page')
  console.log('Flow test passed')
} catch (e) {
  for (const [i, p] of context.pages().entries()) await p.screenshot({ path: `${SHOTS}failed-${i}.png` }).catch(() => undefined)
  throw e
} finally {
  await context.close()
}
