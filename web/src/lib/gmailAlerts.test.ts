// The Apps Script's job alert reader against invented emails. Every email here was written
// for this test after the general look of such alerts; none is a real one, so the reader is
// untested on real alerts (docs/gmail.md says so).
import { describe, expect, it } from 'vitest'
import source from '../../../gmail/JobScoop.gs?raw'

interface AlertJob { id: string; title: string; company: string; place: string; link: string; site: string; at: string; direct: boolean }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function load(globals: Record<string, any> = {}) {
  const module = { exports: {} as Record<string, (...a: never[]) => unknown> }
  const names = Object.keys(globals)
  new Function('module', ...names, source)(module, ...names.map((n) => globals[n]))
  return module.exports
}
const gs = load()
const MAIL = 'https://mail.google.com/mail/u/0/#all/m1'
const read = (from: string, subject: string, html: string, body = '') =>
  gs.alertJobs({ from, subject, html, body, date: '2026-12-20T10:00:00Z', link: MAIL } as never) as AlertJob[]
const short = (jobs: AlertJob[]) => jobs.map((j) => [j.title, j.company, j.place])

const LINKEDIN = 'LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>'
const linkedinCard = (id: string, title: string, company: string, place: string) => `
  <table><tr><td><a href="https://www.linkedin.com/comm/jobs/view/${id}/?trackingId=abc&amp;otpToken=SECRET&amp;midToken=ME"><img src="x.png"></a></td>
  <td><table><tr><td><a href="https://www.linkedin.com/comm/jobs/view/${id}/?trackingId=abc&amp;otpToken=SECRET">${title}</a></td></tr>
  <tr><td><p>${company} &middot; ${place}</p></td></tr><tr><td><p>Easy Apply</p></td></tr><tr><td>3 connections</td></tr></table></td></tr></table>`

describe('job alerts: reading', () => {
  it('LinkedIn: cards, with the sign-in tokens dropped from the links', () => {
    const jobs = read(
      LINKEDIN,
      '“software engineer”: Acme - Backend Engineer and more',
      `<html><head><title>Alert</title><style>.a{}</style></head><body><p>Your job alert for software engineer in India</p><p>2 new jobs match your preferences.</p>
       ${linkedinCard('4012345678', 'Backend Engineer', 'Acme &amp; Co', 'Bengaluru, Karnataka, India (Hybrid)')}
       ${linkedinCard('4012345679', 'AI Engineer (Fresher)', 'Globex', 'India (Remote)')}
       <a href="https://www.linkedin.com/comm/jobs/search?keywords=x">See all jobs on LinkedIn</a><p>This email was intended for Someone (Student)</p></body></html>`,
    )
    expect(short(jobs)).toEqual([
      ['Backend Engineer', 'Acme & Co', 'Bengaluru, Karnataka, India (Hybrid)'],
      ['AI Engineer (Fresher)', 'Globex', 'India (Remote)'],
    ])
    expect(jobs[0]).toMatchObject({ id: 'linkedin:4012345678', link: 'https://www.linkedin.com/jobs/view/4012345678/', site: 'LinkedIn', direct: true })
    expect(JSON.stringify(jobs)).not.toMatch(/SECRET|ME"|Someone|preferences/)
  })

  it('LinkedIn: plain text when there is no HTML', () => {
    const body = `Your job alert for ai engineer in Hyderabad\n2 new jobs match your preferences.\n\nMachine Learning Engineer\nInitech\nHyderabad, Telangana, India\nActively recruiting\nView job: https://www.linkedin.com/comm/jobs/view/4099999991/?trackingId=1\n\n---------------------------------------------------------\n\nData Analyst\nHooli\nPune, Maharashtra, India\nView job: https://www.linkedin.com/comm/jobs/view/4099999992/?trackingId=2\n\n---------------------------------------------------------\nSee all jobs on LinkedIn: https://www.linkedin.com/comm/jobs/search?x=1`
    const jobs = read(LINKEDIN, 'ai engineer: 2 new jobs', '', body)
    expect(short(jobs)).toEqual([
      ['Machine Learning Engineer', 'Initech', 'Hyderabad, Telangana, India'],
      ['Data Analyst', 'Hooli', 'Pune, Maharashtra, India'],
    ])
  })

  it('Naukri: company, rating, years and pay lines; a link through a counter opens the email instead', () => {
    const jobs = read(
      'Naukri Job Alert <jobalert@naukri.com>',
      'Python Developer jobs for you',
      `<div>Hi, here are new jobs</div>
       <div><a href="https://www.naukri.com/job-listings-python-developer-acme-hyderabad-0-to-2-years-081226501234?src=jobalert&amp;sid=9">Python Developer</a><div>Acme Software 4.1 (120 Reviews)</div><div>0-2 Yrs</div><div>Not disclosed</div><div>Hyderabad, Bengaluru</div></div>
       <div><a href="https://www.naukri.com/mailers/click?u=zzz">Full Stack Developer</a><div>Globex Labs</div><div>1-3 Yrs</div><div>6-9 Lacs PA</div><div>Pune</div></div>
       <div><a href="https://www.naukri.com/mailers/click?u=all">View all jobs</a></div>`,
    )
    expect(short(jobs)).toEqual([
      ['Python Developer', 'Acme Software', 'Hyderabad, Bengaluru'],
      ['Full Stack Developer', 'Globex Labs', 'Pune'],
    ])
    expect(jobs[0].link).toBe('https://www.naukri.com/job-listings-python-developer-acme-hyderabad-0-to-2-years-081226501234')
    expect(jobs[1]).toMatchObject({ link: MAIL, direct: false })
  })

  it('Wellfound, Indeed, Instahyre and Internshala shapes', () => {
    const w = read(
      'Wellfound <team@hi.wellfound.com>',
      '3 new jobs for you',
      `<h2>Acme AI</h2><p>Agents for insurance teams</p>
       <a href="https://wellfound.com/jobs/3111111-founding-engineer?utm=1">Founding Engineer</a><p>Acme AI</p><p>Remote (India) • ₹12L – ₹20L</p>`,
    )
    expect(short(w)).toEqual([['Founding Engineer', 'Acme AI', 'Remote (India)']])
    const i = read(
      'Indeed <donotreply@jobalert.indeed.com>',
      '2 new software engineer jobs in Pune',
      `<table><tr><td><a href="https://in.indeed.com/viewjob?jk=0a1b2c3d4e5f6071&amp;tk=PRIVATE">Software Engineer</a></td></tr><tr><td>Initech Pvt Ltd</td></tr><tr><td>Pune, Maharashtra</td></tr><tr><td>Just posted</td></tr></table>`,
    )
    expect(short(i)).toEqual([['Software Engineer', 'Initech Pvt Ltd', 'Pune, Maharashtra']])
    expect(i[0].link).toBe('https://in.indeed.com/viewjob?jk=0a1b2c3d4e5f6071')
    const h = read(
      'Instahyre <alerts@instahyre.com>',
      'New opportunities for you',
      `<div><a href="https://www.instahyre.com/job-312345-backend-engineer-at-globex-bangalore/">Backend Engineer</a></div><div>Globex</div><div>Bangalore</div>`,
    )
    expect(short(h)).toEqual([['Backend Engineer', 'Globex', 'Bangalore']])
    const n = read(
      'Internshala <recommendations@internshala.com>',
      'Internships recommended for you',
      `<a href="https://internshala.com/internship/detail/work-from-home-python-internship-at-hooli1734567890">Python Development</a><p>Hooli</p><p>Work From Home</p><p>₹ 15,000 /month</p>`,
    )
    expect(short(n)).toEqual([['Python Development', 'Hooli', 'Work From Home']])
  })

  // Written after the rules were finished, to see how they do on layouts they were not made for.
  it('layouts written afterwards', () => {
    const c = read(
      'Cutshort <jobs@cutshort.io>',
      'Acme and 4 others are hiring for your skills',
      `<table><tr><td><a href="https://cutshort.io/job/Backend-Developer-Bengaluru-Bangalore-Acme-aB3xY9Qz?ref=mail"><b>Backend Developer</b></a><br>at <b>Acme</b><br>Bengaluru (Bangalore)<br>1 - 3 yrs<br>₹8L - ₹14L / yr</td></tr></table>`,
    )
    expect(short(c)).toEqual([['Backend Developer', 'Acme', 'Bengaluru (Bangalore)']])
    const h = read(
      'Hirist <alerts@hirist.tech>',
      'Job alert: python',
      `<a href="https://www.hirist.tech/j/globex-python-developer-0-2-yrs-1456789">Globex - Python Developer (0-2 yrs)</a><p>Globex</p><p>Gurgaon/Gurugram</p>`,
    )
    expect(h[0]).toMatchObject({ company: 'Globex', place: 'Gurgaon/Gurugram' })
    const f = read(
      'foundit <jobalerts@foundit.in>',
      'New jobs matching your alert',
      `<div><a href="https://www.foundit.in/job/associate-software-engineer-initech-chennai-29876543?utm=a"><span>Associate Software Engineer</span></a><span>Initech Solutions</span><div>0-1 Years | Chennai</div></div>`,
    )
    expect(short(f)).toEqual([['Associate Software Engineer', 'Initech Solutions', 'Chennai']])
    // One link around the whole card.
    const w = read(
      'LinkedIn <jobs-listings@linkedin.com>',
      'Hooli is hiring a Software Engineer',
      `<a href="https://www.linkedin.com/comm/jobs/view/software-engineer-at-hooli-4055555555?refId=1"><div>Software Engineer</div><div>Hooli</div><div>Remote</div><div>Actively recruiting</div></a>`,
    )
    expect(short(w)).toEqual([['Software Engineer', 'Hooli', 'Remote']])
  })

  it('never keeps a link to another site, nor javascript', () => {
    const jobs = read(
      LINKEDIN,
      'New jobs for you',
      `<a href="https://linkedin.com.evil.test/jobs/view/4012345678">Backend Engineer</a><p>Acme</p>
       <a href="javascript:alert(1)">Frontend Engineer</a><p>Acme</p>
       <a href="http://www.linkedin.com/jobs/view/4012345671">Data Engineer</a><p>Acme</p>`,
    )
    expect(jobs).toEqual([])
    expect(gs.jobLink('https://www.linkedin.com@evil.test/jobs/view/4012345678' as never, { site: 'LinkedIn', domains: ['linkedin.com'], job: /(\d{6,})/ } as never)).toBeNull()
  })

  it('ignores other emails, even from the same sites', () => {
    const html = linkedinCard('4012345678', 'Backend Engineer', 'Acme', 'India')
    expect(read('LinkedIn <jobs-noreply@linkedin.com>', 'Your application was sent to Acme', html)).toEqual([])
    expect(read('LinkedIn <messages-noreply@linkedin.com>', 'Priya sent you a message', html)).toEqual([])
    expect(read('LinkedIn <notifications-noreply@linkedin.com>', 'Congratulate Ravi on a new role', html)).toEqual([])
    expect(read('Jobs <alerts@evil.test>', '30 new jobs for you', html)).toEqual([])
    expect(read(LINKEDIN, 'New jobs', '')).toEqual([])
  })
})

describe('job alerts: apart from tracking', () => {
  const classify = (from: string, subject: string, body: string) => gs.classify({ id: 'm', from, subject, body, date: '2026-12-20T10:00:00Z', link: MAIL } as never)
  it('an alert never becomes an application; a reply through the same site still does', () => {
    expect(classify('Wellfound <team@hi.wellfound.com>', 'New jobs matching your profile', 'Thank you for applying in the past. Schedule an interview today.')).toBeNull()
    expect(classify('Instahyre <alerts@instahyre.com>', 'Opportunities for you', 'We received your application')).toBeNull()
    expect(classify('Wellfound <team@hi.wellfound.com>', 'Interview request from Hooli', 'We would like to schedule an interview with you.')).toMatchObject({ stage: 'interview' })
    expect(classify('Wellfound <team@hi.wellfound.com>', 'Update from Hooli', 'Unfortunately, Hooli has decided to pursue other candidates.')).toMatchObject({ stage: 'rejected' })
  })
})

describe('job alerts: keeping and answering', () => {
  const job = (id: string, at: string) => ({ id, title: 'Engineer', company: 'Acme', place: '', link: MAIL, site: 'LinkedIn', at })
  it('keeps the first sighting for 14 days', () => {
    const now = new Date('2026-12-22T00:00:00Z')
    const out = gs.mergeAlerts([job('a', '2026-12-15T00:00:00Z'), job('old', '2026-12-01T00:00:00Z')] as never, [job('a', '2026-12-20T00:00:00Z'), job('b', '2026-12-21T00:00:00Z')] as never, now as never) as AlertJob[]
    expect(out.map((j) => [j.id, j.at.slice(8, 10)])).toEqual([['b', '21'], ['a', '15']])
  })

  it('a scan reads alerts only from known senders and answers them next to the events', () => {
    const props = new Map<string, string>([['token', 'secret-token']])
    const p = { getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => void props.set(k, v), deleteProperty: (k: string) => void props.delete(k) }
    const opened: string[] = []
    const msg = (from: string, subject: string) => ({
      getId: () => 'm1', getFrom: () => from, getSubject: () => subject, getPlainBody: () => 'Private words of the email', getDate: () => new Date(Date.now() - 3600000),
      getBody: () => (opened.push(from), linkedinCard('4012345678', 'Backend Engineer', 'Acme', 'India')),
    })
    let query = ''
    const g = load({
      GmailApp: { search: (q: string) => ((query = q), [{ getMessages: () => [msg(LINKEDIN, 'New jobs for you'), msg('Mom <mom@gmail.com>', 'New jobs for you')] }]) },
      PropertiesService: { getScriptProperties: () => p },
      console: { log: () => {} },
    })
    expect(g.scanAlerts(0 as never)).toBe(1)
    expect(query).toMatch(/from:\(linkedin\.com OR naukri\.com/)
    expect(opened).toEqual([LINKEDIN])
    const answer = JSON.parse((g.respond({ token: 'secret-token' } as never, p as never) as { text: string }).text)
    expect(answer.alerts).toHaveLength(1)
    expect([...props.values()].join()).not.toContain('Private words')
  })
})
