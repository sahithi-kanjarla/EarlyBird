// The real extension on saved copies of real forms, served offline at the sites' own addresses.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { open } from './chrome.mjs'

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url))
const form = (n) => readFileSync(at(`tests/fixtures/${n}.html`), 'utf8')
const practice = readFileSync(at('tests/practice.html'), 'utf8')
const PAGES = {
  'https://jobs.lever.co/example/1/apply': form('lever'),
  'https://jobs.ashbyhq.com/example/1/application': form('ashby'),
  'https://job-boards.greenhouse.io/example/jobs/1': form('greenhouse'),
  'https://job-boards.greenhouse.io/embed/job_app?for=example': practice,
  'https://jobs.lever.co/embedded': '<h1>A company page</h1><iframe width="900" height="800" src="https://job-boards.greenhouse.io/embed/job_app?for=example"></iframe>',
  'https://jobs.lever.co/nothing': '<h1>No form here</h1><form><input type="email"></form>',
}
const { context, id, panelFor, fill } = await open([], { offline: true })
const strays = []
await context.route(/^https?:/, (r) => {
  const body = PAGES[r.request().url()]
  if (body && r.request().method() === 'GET') return r.fulfill({ contentType: 'text/html; charset=utf-8', body })
  strays.push(`${r.request().method()} ${r.request().url()}`)
  return r.abort()
})
const start = async (url) => {
  const page = await context.newPage()
  await page.goto(url)
  return { page, panel: await panelFor(page) }
}
const get = (res, label) => res.rows.find((r) => r.label.replace(' *', '') === label)
try {
  { // Lever: text, resume, personal questions
    const { page, panel } = await start('https://jobs.lever.co/example/1/apply')
    await page.fill('[name="org"]', 'Typed by me')
    const res = await fill(panel)
    assert.equal(await page.inputValue('[name="name"]'), 'Asha Example')
    assert.equal(await page.inputValue('[name="org"]'), 'Typed by me')
    assert.equal(await page.$eval('[name="resume"]', (e) => e.files[0].name), 'Asha Example.pdf')
    assert.equal(get(res, 'What gender do you identify as?').group, 'Only you can answer')
    assert.equal(await page.locator('input:checked').count(), 0)
    // An answer typed on the page can be saved and reused; it names no company, so it is green.
    await page.fill('[name="urls[Twitter]"]', 'none')
    await panel.getByRole('button', { name: 'Save answer' }).last().waitFor({ timeout: 5000 })
    await panel.locator('li', { hasText: 'Twitter URL' }).getByRole('button', { name: 'Save answer' }).click()
    await panel.locator('li', { hasText: 'Twitter URL' }).getByText('Saved', { exact: true }).waitFor()
    await page.reload()
    const again = await fill(panel)
    assert.deepEqual([get(again, 'Twitter URL').group, get(again, 'Twitter URL').value], ['Filled', 'none'])
  }
  { // Ashby and Greenhouse saved copies: nothing breaks without the sites' own code
    for (const url of ['https://jobs.ashbyhq.com/example/1/application', 'https://job-boards.greenhouse.io/example/jobs/1']) {
      const { panel } = await start(url)
      const res = await fill(panel)
      assert.equal(get(res, 'Resume') ? get(res, 'Resume').group : get(res, 'Resume/CV').group, 'Filled')
      assert.ok(res.rows.filter((r) => r.group === 'Filled').length >= 3, url)
    }
  }
  { // A form in a frame inside a company's page, with lists, a phone box and yes/no buttons that work
    const { page, panel } = await start('https://jobs.lever.co/embedded')
    const res = await fill(panel)
    const frame = page.frames()[1]
    for (const [label, group, value] of [
      ['Location (City)', 'Please check', 'Hyderabad, Telangana, India'],
      ['Are you authorized to work in India?', 'Please check', 'Yes'],
      ['Will you need sponsorship to work in the United States?', 'Please check', 'Yes'],
      ['Graduation year', 'Filled', '2026'],
      ['I agree to the privacy policy', 'Only you can answer', ''],
      ['Why us?', 'Needs you', ''],
    ]) assert.deepEqual([label, get(res, label)?.group, get(res, label)?.value], [label, group, value])
    assert.equal(await frame.evaluate(() => window.submitted), 0)
    assert.equal(await frame.inputValue('#trap'), '')
    mkdirSync(at('test-results'), { recursive: true })
    await page.bringToFront()
    await page.waitForTimeout(300)
    await page.screenshot({ path: at('test-results/form.png') })
    await panel.screenshot({ path: at('test-results/panel.png'), fullPage: true })
  }
  { // A page without an application form
    const { panel } = await start('https://jobs.lever.co/nothing')
    assert.match((await fill(panel)).message, /No application form/)
  }
  { // Settings: import adds only what is empty; delete removes everything
    const page = await context.newPage()
    await page.goto(`chrome-extension://${id}/settings.html`)
    await page.screenshot({ path: at('test-results/settings.png'), fullPage: true })
    page.on('dialog', (d) => d.accept())
    await page.click('#delete')
    await page.getByText('Everything is deleted.').waitFor()
    await page.fill('#city', 'Pune')
    await page.locator('#city').blur()
    await page.setInputFiles('#profile', at('../profile.example/profile.yaml'))
    await page.getByText(/^Added \d+ details/).waitFor()
    assert.deepEqual([await page.inputValue('#city'), await page.inputValue('#firstName')], ['Pune', 'Asha'])
  }
  assert.deepEqual(strays, [], 'nothing may be sent anywhere')
  console.log('Browser test passed')
} finally {
  await context.close()
}
