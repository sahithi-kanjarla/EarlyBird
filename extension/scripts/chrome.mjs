// Opens Chromium with the built extension and made-up details. Used by both browser tests.
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const built = fileURLToPath(new URL('../dist', import.meta.url))
const pdf = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'
export const DETAILS = {
  firstName: 'Asha', lastName: 'Example', preferredName: '', email: 'asha@example.com', phone: '+919000000000',
  city: 'Hyderabad', country: 'India', linkedin: 'https://www.linkedin.com/in/asha-example',
  github: 'https://github.com/asha-example', portfolio: 'https://asha.example.com', college: 'Example College',
  degree: 'B.Tech', fieldOfStudy: 'Computer Science', gradYear: '2026', cgpa: '8.4', currentCompany: 'Example Labs',
  currentTitle: 'Intern', yearsExperience: '0', noticePeriod: 'Immediate', currentPay: '', expectedPay: '10 LPA',
  workCountries: 'India', relocate: 'Yes', skills: 'Python, React, SQL',
}

/** `extraSites`: a test-only copy of the extension that may also open these sites. A person gives
 *  that permission by clicking the toolbar icon, which a test cannot do. `offline`: pages come only
 *  from the test itself; anything else, favicons included, goes to a closed door. */
export async function open(extraSites = [], { offline = false } = {}) {
  let dist = built
  if (extraSites.length) {
    dist = mkdtempSync(join(tmpdir(), 'apply-helper-dist-'))
    cpSync(built, dist, { recursive: true })
    const manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'))
    manifest.host_permissions.push(...extraSites)
    writeFileSync(join(dist, 'manifest.json'), JSON.stringify(manifest))
  }
  const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'apply-helper-')), {
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chromium' }),
    headless: true, viewport: { width: 1100, height: 900 }, deviceScaleFactor: Number(process.env.SCALE ?? 1),
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, ...(offline ? ['--proxy-server=127.0.0.1:9'] : [])],
  })
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 15000 }))
  await worker.evaluate((s) => chrome.storage.local.set(s), {
    details: DETAILS, answers: {}, resume: { name: 'Asha Example.pdf', type: 'application/pdf', base64: Buffer.from(pdf).toString('base64') },
  })
  const id = worker.url().split('/')[2]
  /** The side panel, opened as a page of its own and pointed at `page`. */
  async function panelFor(page) {
    const tab = await worker.evaluate(async (url) => (await chrome.tabs.query({})).find((t) => t.url === url)?.id, page.url())
    const panel = await context.newPage()
    await panel.setViewportSize({ width: 380, height: 900 })
    await panel.goto(`chrome-extension://${id}/panel.html?tab=${tab}`)
    return panel
  }
  /** Press Fill and wait for the result. */
  async function fill(panel) {
    await panel.click('#fill')
    await panel.waitForFunction(() => !document.getElementById('fill').disabled, null, { timeout: 40000 })
    const rows = await panel.$$eval('.group', (gs) => gs.flatMap((g) => [...g.querySelectorAll('li')].map((li) => ({
      group: g.querySelector('summary').textContent.replace(/ \(\d+\)$/, ''), label: li.querySelector('.label').textContent,
      value: li.querySelector('.value')?.textContent ?? '', note: li.querySelector('.note')?.textContent ?? '',
    }))))
    return { message: await panel.textContent('#message'), rows }
  }
  return { context, worker, id, panelFor, fill }
}
