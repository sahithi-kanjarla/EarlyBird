// Auto apply in a real browser, on the practice form only: this is the one place where the helper
// really presses Submit. Every stop rule that needs a page is tried. No request leaves this machine.
// The parts run side by side, each in a browser of its own. Needs `npm run build` in web/ first.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { open } from './chrome.mjs'

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url))
const SITE = 'https://sahithi-kanjarla.github.io/JobScoop/'
const WEB = at('../web/dist/')
const SHOTS = at('test-results/')
mkdirSync(SHOTS, { recursive: true })
const practice = readFileSync(at('tests/practice-apply.html'), 'utf8')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const HEARD = { 'how did you hear about us': { question: 'How did you hear about us?', answer: 'JobScoop', company: '' } }
const JD = `Build web apps with React and TypeScript.\n${'You will work with a small team on tools people use every day. '.repeat(12)}`

async function browser(name) {
  const b = await open([], { offline: true })
  b.context.setDefaultTimeout(10_000)
  const strays = []
  const received = []
  /** A company in the made-up feed can show another kind of page. */
  const kinds = {}
  const asked = []
  b.context.on('console', (m) => {
    if (m.text().startsWith('RECEIVED ')) received.push({ url: m.page().url(), ...JSON.parse(m.text().slice(9)) })
  })
  await b.context.route(/^https?:/, (r) => {
    const url = new URL(r.request().url())
    const send = (contentType, body, status = 200) => r.fulfill({ status, contentType, body, headers: { 'access-control-allow-origin': '*' } })
    if (url.host === 'api.groq.com') {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers })
      const q = JSON.parse(JSON.parse(r.request().postData()).messages[1].content).question
      asked.push(q)
      const draft = /proud/.test(q) ? 'I built AskDocs. It answers questions from documents, and people can check where each answer came from.' : 'I like tools people open every day. I built AskDocs, a RAG search over documents, and learned most from the questions it got wrong.'
      return r.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: JSON.stringify({ draft }) } }] }) })
    }
    if (r.request().method() !== 'GET') return strays.push(`${r.request().method()} ${url}`), r.abort()
    if (url.href.startsWith(SITE)) {
      const file = WEB + (url.pathname.slice('/JobScoop/'.length) || 'index.html')
      return url.pathname.includes('/data/') || !existsSync(file) ? send('text/plain', 'missing', 404) : send(TYPES[extname(file)] ?? 'application/octet-stream', readFileSync(file))
    }
    if (url.host === 'api.lever.co') return send('application/json', JSON.stringify({ descriptionPlain: JD }))
    // jobs.lever.co/<what should happen>/<number>/apply
    if (url.host === 'jobs.lever.co') return send('text/html; charset=utf-8', practice.replace("location.hash.slice(1) || 'ok'", JSON.stringify(kinds[url.pathname.split('/')[1]] ?? url.pathname.split('/')[1])))
    if (url.host !== '127.0.0.1:8765') strays.push(`GET ${url}`)
    return r.abort()
  })
  await b.worker.evaluate((answers) => chrome.storage.local.set({ answers }), HEARD)
  const store = () => b.worker.evaluate(() => chrome.storage.local.get(null))
  /** Give the helper a resume for each kind of page, and a group of them. */
  const group = (modes, { on = true, applied = [], score = 80 } = {}) => b.worker.evaluate(async ([ms, isOn, done, points]) => {
    const jobs = ms.map((m) => ({ id: `lever:${m}:1`, score: points }))
    for (const m of ms) {
      await chrome.storage.local.set({ [`pack:lever:${m}:1`]: { id: `lever:${m}:1`, title: `Job ${m}`, company: `Co ${m}`, applyUrl: `https://jobs.lever.co/${m}/1`, country: '', description: 'JD', letter: null, madeAt: new Date().toISOString(), resume: { name: `for-${m}.pdf`, type: 'application/pdf', base64: btoa(`%PDF-1.4 ${m}`.padEnd(24)) } } })
    }
    for (const a of done) await chrome.storage.local.set({ [`applied:${a.id}`]: a })
    await chrome.storage.local.set({ settings: { autoStart: false, auto: { on: isOn, perDay: 10, perCompany: 2, minScore: 60 } }, group: { jobs, paused: [] } })
  }, [modes, on, applied, score])
  const start = async (how = 'submit') => {
    const run = await b.context.newPage()
    await run.setViewportSize({ width: 480, height: 820 })
    await run.goto(`chrome-extension://${b.id}/run.html`)
    if (how) await run.locator(`input[name="mode"][value="${how}"]`).check()
    return run
  }
  const list = (run) => run.$$eval('#lists section', (ss) => Object.fromEntries(ss.flatMap((s) => [...s.querySelectorAll('ul.jobs > li')].map((li) => [li.querySelector('.title').textContent.split(' ')[1], { in: s.querySelector('h2').textContent.replace(/ \(.*/, ''), why: [...li.querySelectorAll(':scope > .note')].map((n) => n.textContent).join(' | ') }]))))
  const done = (run, ms = 60_000) => run.getByText(/^Done\./).waitFor({ timeout: ms })
  const shot = (page, n, fullPage = false) => page.screenshot({ path: `${SHOTS}${name}-${n}.png`, fullPage })
  return { ...b, strays, received, kinds, asked, store, group, start, list, done, shot }
}

const parts = {
  /** A normal submit, a rejected form, and what it must leave to the user. */
  async sends(b) {
    await b.group(['ok', 'reject', 'consent', 'personal', 'unknown'], { on: false })
    const run = await b.start()
    assert.ok(await run.locator('#start').isHidden(), 'no Start while it is off')
    assert.ok(await run.locator('#turnOn').isDisabled())
    await b.shot(run, 'off', true)
    await run.locator('#understood').check()
    await run.locator('#turnOn').click()
    await run.locator('#start').click()
    await run.locator('#countdown').waitFor()
    assert.equal(b.received.length, 0, 'nothing is sent during the countdown')
    const form = b.context.pages().find((p) => p.url().includes('jobs.lever.co/ok'))
    await b.shot(form, 'form')
    await b.shot(run, 'countdown', true)
    await b.done(run)
    await b.shot(run, 'done', true)
    const l = await b.list(run)
    assert.equal(l.ok.in, 'Sent')
    assert.match(l.reject.why, /did not accept it: This email address is not valid here/)
    assert.match(l.consent.why, /Only you can answer “I agree/)
    assert.match(l.personal.why, /Only you can answer “Do you have a disability/)
    assert.match(l.unknown.why, /Needs your answer: “What is your favourite database/)
    assert.deepEqual(b.received.map((r) => [r.url.split('/')[3], r.cv, r.heard]), [['ok', 'for-ok.pdf', 'JobScoop'], ['reject', 'for-reject.pdf', 'JobScoop']])
    const s = await b.store()
    assert.deepEqual(['ok', 'reject'].map((m) => s[`applied:lever:${m}:1`].state), ['sent', 'rejected'])
    const records = Object.entries(s).filter(([k]) => k.startsWith('record:')).map(([, r]) => r)
    assert.deepEqual(records.map((r) => [r.id, r.tailored, r.resume.name]), [['lever:ok:1', true, 'for-ok.pdf']])
    assert.ok(records[0].answers.some((a) => a.question === 'Email' && a.answer === 'asha@example.com'))
    // The same group again: neither is ever sent a second time.
    await run.close()
    await b.group(['ok', 'reject'])
    const again = await b.start()
    await again.locator('#start').click()
    await b.done(again)
    const l2 = await b.list(again)
    assert.match(l2.ok.why, /already applied/)
    assert.match(l2.reject.why, /did not accept it last time/)
    assert.equal(b.received.length, 2)
  },

  /** An unclear result is never tried again; captchas stop it before and after. */
  async unclear(b) {
    await b.group(['unclear', 'latecaptcha', 'captcha', 'two'])
    const run = await b.start()
    await run.locator('#start').click()
    await b.done(run, 80_000)
    const l = await b.list(run)
    assert.match(l.unclear.why, /could not see if it was sent/)
    assert.match(l.latecaptcha.why, /prove you are a person/)
    assert.match(l.captcha.why, /prove you are a person/)
    assert.match(l.two.why, /more than one Submit button/)
    assert.deepEqual(b.received.map((r) => r.url.split('/')[3]), ['unclear', 'latecaptcha'])
    await run.close()
    await b.group(['unclear', 'latecaptcha'])
    const again = await b.start()
    await again.locator('#start').click()
    await b.done(again)
    for (const x of Object.values(await b.list(again))) assert.match(x.why, /may already have been sent/)
    assert.equal(b.received.length, 2)
    assert.ok(!Object.keys(await b.store()).some((k) => k.startsWith('record:')), 'an unclear one is not marked as applied')
  },

  /** Cancel in the window, Cancel on the page, Stop, a closed job, a login, and the limits. */
  async stops(b) {
    await b.group(['a', 'b', 'closed', 'login', 'c', 'd'])
    const run = await b.start()
    await run.locator('#start').click()
    await run.getByText(/Sending Job a .* in 8 seconds/).waitFor({ timeout: 15_000 })
    await run.locator('#cancel').click()
    await run.getByText(/Sending Job b .* in 9 seconds/).waitFor({ timeout: 15_000 })
    // The page's own Cancel sits in a closed box at the top middle of the page.
    const form = b.context.pages().find((p) => p.url().includes('jobs.lever.co/b/'))
    await form.keyboard.press('Tab')
    const { x, y } = await form.evaluate(() => ({ x: innerWidth / 2, y: 30 }))
    for (let dx = 120; dx <= 330 && !(await run.locator('#countdown').isHidden()); dx += 30) await form.mouse.click(x + dx, y)
    await run.getByText(/Sending Job c /).waitFor({ timeout: 60_000 })
    await run.locator('#stop').click()
    await b.done(run)
    const l = await b.list(run)
    assert.match(l.a.why, /You cancelled it/)
    assert.match(l.b.why, /You cancelled it/)
    assert.match(l.closed.why, /may be closed/)
    assert.match(l.login.why, /log in first/)
    assert.match(l.c.why, /pressed Stop/)
    assert.equal(l.d.in, 'Next')
    await run.close()
    const today = Array.from({ length: 10 }, (_, i) => ({ id: `lever:x${i}:1`, title: 'T', company: `X${i}`, at: new Date().toISOString(), how: 'auto', state: 'sent' }))
    await b.group(['e'], { score: 40 })
    let next = await b.start()
    await next.locator('#start').click()
    await b.done(next)
    assert.match((await b.list(next)).e.why, /40 of 100/)
    await next.close()
    await b.group(['f'], { applied: today })
    next = await b.start()
    await next.locator('#start').click()
    await b.done(next)
    assert.match((await b.list(next)).f.why, /limit of 10/)
    assert.deepEqual(b.received, [], 'nothing was sent')
  },

  /** "I'll review and submit": every form is filled and left open, and nothing is ever sent by the
   *  helper, even with "Submit for me" turned on. Only the user's own press sends one. */
  async review(b) {
    await b.group(['ok', 'consent', 'personal', 'login', 'closed'])
    // Anything that would put the submit code into a page fails this test.
    const run = await b.start(null)
    await run.evaluate(() => {
      window.files = []
      const real = chrome.scripting.executeScript.bind(chrome.scripting)
      chrome.scripting.executeScript = (o) => { if (o.files) window.files.push(...o.files); return real(o) }
    })
    await b.shot(run, 'choice', true)
    await run.locator('#start').click()
    await run.getByText(/Nothing was submitted\./).waitFor({ timeout: 60_000 })
    await b.shot(run, 'ready', true)
    let l = await b.list(run)
    for (const m of ['ok', 'consent', 'personal', 'login']) assert.equal(l[m].in, 'Ready for you', m)
    assert.equal(l.closed.in, 'Needs you')
    assert.match(l.consent.why, /1 question needs your answer/)
    await run.waitForTimeout(3000)
    assert.deepEqual(b.received, [], 'the helper sent nothing')
    assert.deepEqual([...new Set(await run.evaluate(() => window.files))], ['content.js'])
    const page = (m) => b.context.pages().find((p) => p.url().includes(`jobs.lever.co/${m}/`))
    // After the user logs in, that form is filled too, and still not sent.
    await page('login').click('#account button')
    await run.locator('li', { hasText: 'Job login' }).getByText(/then press Submit/).waitFor()
    assert.equal(await page('login').inputValue('#first'), 'Asha')
    assert.equal(b.received.length, 0)
    // The user changes an answer, submits, and says so: the record has what was really there.
    await page('ok').fill('#linkedin', 'https://www.linkedin.com/in/changed-by-me')
    await run.waitForTimeout(2500)
    await page('ok').click('button[type="submit"]')
    await page('ok').getByText('Thank you for applying!').waitFor()
    assert.equal(b.received.length, 1)
    assert.ok(!Object.keys(await b.store()).some((k) => /^(record|applied):/.test(k)), 'nothing is marked before the user says so')
    await run.locator('li', { hasText: 'Job ok' }).getByRole('button', { name: 'I submitted it' }).click()
    await run.getByText('You submitted this one').waitFor()
    const s = await b.store()
    const [r] = Object.entries(s).filter(([k]) => k.startsWith('record:')).map(([, x]) => x)
    assert.deepEqual([r.id, r.resume.name, r.answers.find((a) => /LinkedIn/.test(a.question)).answer], ['lever:ok:1', 'for-ok.pdf', 'https://www.linkedin.com/in/changed-by-me'])
    assert.equal(s['applied:lever:ok:1'].how, 'you')
    l = await b.list(run)
    assert.equal(l.ok.in, 'Sent')
    // The tab goes to another job's form with other answers: the record stays this job's.
    await page('personal').goto('https://jobs.lever.co/other/2/apply')
    const wrong = b.context.pages().find((p) => p.url().includes('jobs.lever.co/other/'))
    const wp = await b.panelFor(wrong)
    await b.fill(wp)
    await wrong.fill('#linkedin', 'https://www.linkedin.com/in/for-the-other-job')
    await run.waitForTimeout(3500)
    await run.locator('li', { hasText: 'Job personal' }).getByRole('button', { name: 'I submitted it' }).click()
    await run.waitForFunction(() => document.querySelectorAll('#lists section li').length && [...document.querySelectorAll('.note')].filter((n) => n.textContent === 'You submitted this one').length === 2)
    const mine = (await b.store())[Object.keys(await b.store()).find((k) => k.startsWith('record:lever:personal'))]
    assert.equal(mine.resume.name, 'for-personal.pdf')
    assert.ok(!JSON.stringify(mine).includes('for-the-other-job'), 'nothing of another job in the record')
  },

  /** From the web app: a favourite company, a look at the resume, then the helper's own window. */
  async site(b) {
    const site = await b.context.newPage()
    await site.goto(`${SITE}#/profile`)
    await site.locator('input[type="file"][multiple]').first().setInputFiles(['profile.yaml', 'projects.yaml', 'resume-template.tex'].map((f) => at(`../profile.example/${f}`)))
    await site.getByText(/Imported .*projects/).waitFor({ state: 'attached' })
    await site.evaluate(() => localStorage.setItem('jobscoop:saved', JSON.stringify(['lever:quillmark:f9ebdacc-0cb1-e29c-658c-da1495e60af5'])))
    await site.goto(`${SITE}#/group`)
    await site.reload()
    const box = site.getByRole('checkbox', { name: /Realtime Collaboration/ })
    assert.equal(await box.isChecked(), false, 'a saved job is not ticked by itself')
    await box.check()
    await site.getByRole('button', { name: 'Look at the resumes first' }).click()
    await site.getByText('The resumes', { exact: true }).waitFor()
    const open_ = site.getByRole('button', { name: /in the Apply Helper/ })
    assert.ok(await site.getByRole('checkbox', { name: /Realtime Collaboration at/ }).isChecked())
    assert.equal(b.context.pages().filter((p) => p.url().includes('run.html')).length, 0, 'nothing opens before the user says so')
    await b.shot(site, 'group', true)
    const [run] = await Promise.all([b.context.waitForEvent('page'), open_.click()])
    await run.getByText('1 job from JobScoop. Nothing is sent until you press Start.').waitFor()
    await site.getByText(/Ready in the helper’s own window/).waitFor()
    assert.ok(await run.locator('input[value="review"]').isChecked(), 'reviewing is the first choice')
    assert.ok(await run.locator('#off').isHidden())
    await run.locator('input[value="submit"]').check()
    assert.ok(await run.locator('#off').isVisible() && await run.locator('#start').isHidden(), 'submitting is off until the user turns it on')
    // No message can turn it on or start it.
    for (const m of [{ v: 1, type: 'start' }, { v: 1, type: 'settings', auto: { on: true } }]) {
      const r = await site.evaluate(([id, msg]) => new Promise((ok) => chrome.runtime.sendMessage(id, msg, ok)), [b.id, m])
      assert.equal(r.ok, false)
    }
    assert.ok(!(await b.store()).settings?.auto?.on)
    await b.worker.evaluate(() => chrome.storage.local.set({ settings: { autoStart: false, auto: { on: true, perDay: 10, perCompany: 2, minScore: 0 } } }))
    await run.reload()
    await run.locator('input[value="submit"]').check()
    await run.locator('#start').click()
    await b.done(run)
    // The practice page knows no such kind of page, so it accepts the form.
    assert.equal((await b.list(run))['Engineer,'].in, 'Sent')
    assert.equal(b.received.length, 1)
    assert.equal(b.received[0].cv, 'Alex Example - Quillmark - Resume.pdf')
    await site.goto(`${SITE}#/tracker`)
    await site.reload()
    await site.getByText('What you sent').click()
    await site.getByRole('button', { name: b.received[0].cv }).waitFor()
  },

  /** One press for a group: right months, own details, and written answers on the form itself. */
  async essays(b) {
    b.kinds.quillmark = 'essay'
    // The helper knows nothing yet but the common resume: the rest comes from the web app.
    await b.worker.evaluate(() => chrome.storage.local.set({ details: { linkedin: 'https://www.linkedin.com/in/mine' } }))
    const site = await b.context.newPage()
    await site.goto(`${SITE}#/profile`)
    await site.locator('input[type="file"][multiple]').first().setInputFiles(['profile.yaml', 'projects.yaml', 'resume-template.tex'].map((name) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(readFileSync(at(`../profile.example/${name}`), 'utf8').replace('2022 -- 2026', 'Aug 2022 -- Jun 2026')) })))
    await site.getByText(/Imported .*projects/).waitFor({ state: 'attached' })
    await site.evaluate(() => localStorage.setItem('jobscoop:saved', JSON.stringify(['lever:quillmark:f9ebdacc-0cb1-e29c-658c-da1495e60af5'])))
    await site.goto(`${SITE}#/jobs?hours=720&fill=1`)
    await site.reload()
    await site.getByRole('button', { name: 'Show all' }).first().click({ timeout: 2000 }).catch(() => undefined)
    await site.getByRole('checkbox', { name: /Realtime Collaboration/ }).first().check()
    await b.shot(site, 'jobs')
    const [run] = await Promise.all([b.context.waitForEvent('page'), site.getByRole('button', { name: 'Fill 1 application' }).click()])
    await run.getByText(/1 job from JobScoop/).waitFor()
    await site.getByText(/Now press Start filling/).waitFor()
    await run.locator('#start').click()
    await run.getByText(/1 form is filled and open/).waitFor({ timeout: 40_000 })
    const form = b.context.pages().find((p) => p.url().includes('jobs.lever.co/quillmark'))
    const v = (id) => form.inputValue(`[id="${id}"]`)
    assert.deepEqual([await v('start-month--0'), await v('start-year--0'), await v('end-month--0'), await v('end-year--0')], ['August', '2022', 'June', '2026'])
    assert.deepEqual([await v('first'), await v('email'), await v('linkedin')], ['Alex', 'alex@example.com', 'https://www.linkedin.com/in/mine'], 'empty boxes are filled, the user’s own stay')
    // No AI yet: the web app says what is missing, and nothing is made up.
    await site.getByText(/has 2 written questions\. Turn on AI/).waitFor()
    await b.shot(site, 'no-ai')
    assert.equal(await v('why'), '')
    await site.evaluate(() => sessionStorage.setItem('jobscoop.byok', JSON.stringify({ baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', apiKey: 'gsk_pretend' })))
    await form.waitForFunction(() => document.getElementById('why').value && document.getElementById('proud').value, null, { timeout: 20_000 })
    assert.match(await v('why'), /^I like tools people open every day/)
    assert.equal(await v('proud'), 'I built AskDocs.', 'cut after a whole sentence to fit the box')
    await site.getByText(/2 answers written on the form/).waitFor()
    await run.getByText(/Why do you want to work here/).first().waitFor({ state: 'attached' })
    await b.shot(site, 'written')
    await form.bringToFront()
    await b.shot(form, 'form', true)
    await b.shot(run, 'window', true)
    // The user's own words are never replaced, and nothing is sent.
    await form.fill('#why', 'My own words')
    await form.waitForTimeout(4000)
    assert.equal(await v('why'), 'My own words')
    assert.equal(b.asked.length, 2)
    assert.deepEqual(b.received, [])
    assert.ok(!JSON.stringify(await b.store()).includes('gsk_'), 'the AI key never reaches the helper')
  },
}

const only = process.argv.slice(2)
const results = await Promise.allSettled(Object.entries(parts).filter(([n]) => !only.length || only.includes(n)).map(async ([name, part]) => {
  const b = await browser(`auto-${name}`)
  try {
    await part(b)
    assert.deepEqual(b.strays, [], 'nothing may be sent anywhere')
    console.log(`${name}: passed`)
  } catch (e) {
    for (const [i, p] of b.context.pages().entries()) await p.screenshot({ path: `${SHOTS}auto-${name}-failed-${i}.png` }).catch(() => undefined)
    throw new Error(`${name}: ${e.message}\n${e.stack?.split('\n').find((l) => l.includes('auto-test.mjs'))}`)
  } finally {
    await b.context.close()
  }
}))
const bad = results.filter((r) => r.status === 'rejected')
for (const r of bad) console.error(r.reason.message)
if (bad.length) process.exit(1)
console.log('Auto apply test passed')
