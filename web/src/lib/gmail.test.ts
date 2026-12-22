// Tests the Apps Script itself (gmail/JobScoop.gs) against sample emails. All samples
// are written for this test; none come from a real inbox.
import { describe, expect, it } from 'vitest'
import source from '../../../gmail/JobScoop.gs?raw'

type Ev = { id: string; stage: string; company: string; role: string; confidence: string; at: string }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function load(globals: Record<string, any> = {}) {
  const module = { exports: {} as Record<string, (...a: never[]) => unknown> }
  const names = Object.keys(globals)
  new Function('module', ...names, source)(module, ...names.map((n) => globals[n]))
  return module.exports
}
const gs = load()
const classify = (from: string, subject: string, body = '') =>
  gs.classify({ id: 'm1', from, subject, body, date: '2026-12-20T10:00:00Z', link: 'https://mail.google.com/x' } as never) as Ev | null

// [from, subject, body, stage | null, company, confidence]
const SAMPLES: [string, string, string, string | null, string?, string?][] = [
  // applied
  [
    'Acme Recruiting <no-reply@greenhouse.io>',
    'Thank you for applying to Acme',
    'Hi, we received your application for the Backend Engineer role.',
    'applied',
    'Acme',
    'high',
  ],
  ['Sprinto <no-reply@hire.lever.co>', 'Your application to Sprinto', 'Thanks for applying! We have received your application.', 'applied', 'Sprinto', 'high'],
  [
    '"Razorpay Careers" <careers@razorpay.com>',
    'Application received: Software Engineer',
    'Thank you for your interest in Razorpay. Your application has been received.',
    'applied',
    'Razorpay',
    'high',
  ],
  [
    'Ashby <no-reply@ashbyhq.com>',
    'Thanks for applying to Outset!',
    'We have received your application for the Frontend Software Engineer position.',
    'applied',
    'Outset',
    'high',
  ],
  [
    'Workday <acme@myworkday.com>',
    'We received your application',
    'Thank you for applying to the position of Data Analyst at Globex. Your application is under review.',
    'applied',
    'Globex',
    'high',
  ],
  ['Keka <noreply@keka.com>', 'Application submitted at Scimplify', 'Your application to Scimplify is complete.', 'applied', 'Scimplify', 'high'],
  ['Zoho Recruit <notification@zohorecruit.in>', 'Thanks for applying to Freshco', 'We have received your application.', 'applied', 'Freshco', 'high'],
  ['Hiring at Initech <jobs@initech.io>', 'Initech - Application received', 'Thank you for applying. We will be in touch.', 'applied', 'Initech', 'high'],
  // screening
  [
    'Priya from Acme <priya@acme.com>',
    'Quick chat about the Backend Engineer role',
    'Hi! I would like to learn more about you. Can we set up a quick call this week?',
    'screening',
    'Acme',
    'high',
  ],
  [
    'Talent Team <talent@globex.com>',
    'Next steps with Globex',
    'We would like to move you forward to the next step: a 30-minute recruiter call.',
    'screening',
    'Globex',
    'high',
  ],
  ['Lever <no-reply@hire.lever.co>', 'Sprinto - next steps', 'We loved your profile and want to find a time to chat.', 'screening', 'Sprinto', 'high'],
  // assessment
  [
    'HackerRank <no-reply@hackerrank.com>',
    'Invitation: Acme coding test',
    'Acme has invited you to complete the assessment within 7 days.',
    'assessment',
    'Acme',
    'high',
  ],
  ['Hiring <hiring@globex.com>', 'Globex - Online assessment', 'Please complete the online assessment on Codility by Friday.', 'assessment', 'Globex', 'high'],
  [
    'Recruiting <no-reply@greenhouse.io>',
    'Take-home challenge for the Data Engineer role at Initech',
    'Here is your take-home exercise.',
    'assessment',
    'Initech',
    'high',
  ],
  // interview
  [
    'Acme <no-reply@greenhouse.io>',
    'Interview invitation: Backend Engineer at Acme',
    'We would like to schedule an interview with you.',
    'interview',
    'Acme',
    'high',
  ],
  [
    'Calendly <notifications@calendly.com>',
    'Confirmed: Interview with Globex',
    'Your interview with Globex is scheduled for Monday.',
    'interview',
    'Globex',
    'high',
  ],
  ['Neha <neha@initech.io>', 'Technical round', 'We would like to invite you to a technical round next week.', 'interview', 'Neha', 'low'],
  [
    'Ashby <no-reply@ashbyhq.com>',
    'Outset | Final interview',
    'Please book a time for your final interview using the link below.',
    'interview',
    'Outset',
    'high',
  ],
  // rejected
  [
    'Acme Recruiting <no-reply@greenhouse.io>',
    'Your application to Acme',
    'Unfortunately, we have decided to move forward with other candidates.',
    'rejected',
    'Acme',
    'high',
  ],
  [
    'Globex <careers@globex.com>',
    'Update on your application',
    'Thank you for applying. After careful review, we will not be moving forward with your application.',
    'rejected',
    'Globex',
    'high',
  ],
  ['Lever <no-reply@hire.lever.co>', 'Sprinto application update', 'We regret to inform you that the position has been filled.', 'rejected', 'Sprinto', 'high'],
  [
    'Initech Hiring <jobs@initech.io>',
    'Regarding your application',
    "Unfortunately, after reviewing, we won't be proceeding. We'd like to keep your profile for future interviews.",
    'rejected',
    'Initech',
    'high',
  ],
  ['Workable <noreply@workablemail.com>', 'Freshco - Software Engineer', 'You have not been selected for the next round.', 'rejected', 'Freshco', 'high'],
  // offer
  ['Acme People Team <people@acme.com>', 'Offer letter - Backend Engineer', 'We are pleased to extend an offer of employment.', 'offer', 'Acme', 'high'],
  [
    'Globex HR <hr@globex.com>',
    'Congratulations!',
    'We would like to offer you the position of Data Analyst. Your offer letter is attached.',
    'offer',
    'Globex',
    'high',
  ],
  // written after the rules, to check they generalise
  [
    'Greenhouse <no-reply@us.greenhouse-mail.io>',
    'Your application for Product Designer at Zeta',
    'Thanks for applying to Zeta! Our team will review your application.',
    'applied',
    'Zeta',
    'high',
  ],
  [
    'Rahul Mehta <rahul@zeta.tech>',
    'Re: Product Designer at Zeta',
    'Hi, thanks for your time today. We would like to invite you to an onsite interview.',
    'interview',
    'Zeta',
    'high',
  ],
  ['Wellfound <team@hi.wellfound.com>', 'Update from Hooli', 'Unfortunately, Hooli has decided to pursue other candidates.', 'rejected', 'Hooli', 'high'],
  [
    'Hooli Talent Acquisition <careers@hooli.xyz>',
    'Coding challenge',
    'Please complete the coding challenge on HackerEarth within 3 days.',
    'assessment',
    'Hooli',
    'high',
  ],
  [
    'SmartRecruiters <noreply@smartrecruiters.com>',
    'Thank you for your application to Pied Piper',
    'Your application has been received.',
    'applied',
    'Pied Piper',
    'high',
  ],
  // not about my application
  [
    'LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>',
    '30 new jobs for software engineer',
    'Apply now to Acme, Globex and more. Thank you for applying',
    null,
  ],
  ['Naukri <info@naukri.com>', 'Jobs you may be interested in', 'Recommended jobs for you', null],
  ['Indeed <alert@indeed.com>', 'New jobs matching software engineer', 'Your application is one click away', null],
  ['Acme <news@acme.com>', 'Acme newsletter: December', 'Unfortunately, the event is cancelled.', null],
  ['Mom <mom@gmail.com>', 'Dinner', 'Come home early.', null],
  ['GitHub <noreply@github.com>', 'Your pull request was merged', 'Thanks for your contribution.', null],
  ['Google <no-reply@accounts.google.com>', 'Security alert', 'A new sign-in on Windows.', null],
  ['Devfolio <hello@devfolio.co>', 'Webinar: how to win hackathons', 'Join our webinar to get an interview-ready portfolio.', null],
  ['Amazon <order@amazon.in>', 'Your order has been received', 'Thanks for your order.', null],
  ['Glassdoor <noreply@glassdoor.com>', 'Thank you for applying', 'Companies are hiring.', null],
]

describe('Gmail script: sorting emails', () => {
  it.each(SAMPLES)('%s | %s', (from, subject, body, stage, company, confidence) => {
    const e = classify(from, subject, body)
    if (stage === null) return expect(e).toBeNull()
    expect(e?.stage).toBe(stage)
    if (company !== undefined) expect(e?.company).toBe(company)
    if (confidence) expect(e?.confidence).toBe(confidence)
  })

  it('reads the role when the email names it', () => {
    expect(classify('A <no-reply@greenhouse.io>', 'Thank you for applying to Acme', 'We received your application for the Backend Engineer role.')?.role).toBe(
      'Backend Engineer',
    )
    expect(classify('A <no-reply@greenhouse.io>', 'Thank you for applying to Acme', 'Hi!')?.role).toBe('')
  })

  it('knows hiring systems by domain, including subdomains', () => {
    expect(gs.isAts('hire.lever.co' as never)).toBe(true)
    expect(gs.isAts('mail.greenhouse.io' as never)).toBe(true)
    expect(gs.isAts('evil-lever.co' as never)).toBe(false)
    expect(gs.rootDomain('mail.acme.co.in' as never)).toBe('acme.co.in')
  })
})

describe('Gmail script: storage and web app', () => {
  const store = () => {
    const m = new Map<string, string>()
    return {
      getProperty: (k: string) => m.get(k) ?? null,
      setProperty: (k: string, v: string) => void m.set(k, v),
      deleteProperty: (k: string) => void m.delete(k),
      m,
    }
  }

  it('splits long lists into values under 9 KB and reads them back', () => {
    const p = store()
    const events = Array.from({ length: 200 }, (_, i) => ({ id: `m${i}`, stage: 'applied', company: 'Acme'.repeat(5), at: '2026-12-20T10:00:00Z' }))
    gs.saveJson(p as never, 'events' as never, events as never)
    expect(Number(p.m.get('events:n'))).toBeGreaterThan(2)
    expect([...p.m.values()].every((v) => v.length <= 9000)).toBe(true)
    expect(gs.loadJson(p as never, 'events' as never, [] as never)).toEqual(events)
    gs.saveJson(p as never, 'events' as never, [] as never) // shrinking removes old parts
    expect(p.m.get('events:n')).toBe('1')
    expect(p.m.has('events:2')).toBe(false)
  })

  it('keeps new events, drops old ones, newest first', () => {
    const now = new Date('2026-12-22T00:00:00Z')
    const out = gs.mergeEvents(
      [
        { id: 'a', at: '2026-01-01T00:00:00Z' },
        { id: 'b', at: '2026-12-01T00:00:00Z' },
      ] as never,
      [
        { id: 'c', at: '2026-12-21T00:00:00Z' },
        { id: 'b', at: '2026-12-01T00:00:00Z' },
      ] as never,
      now as never,
    ) as { id: string }[]
    expect(out.map((e) => e.id)).toEqual(['c', 'b'])
  })

  it('answers only with the right token, as JSON or JSONP', () => {
    const p = store()
    p.setProperty('token', 's3cret')
    gs.saveJson(p as never, 'events' as never, [{ id: 'x' }] as never)
    const bad = gs.respond({ token: 'nope' } as never, p as never) as { text: string }
    expect(JSON.parse(bad.text)).toEqual({ error: 'wrong or missing token' })
    expect(JSON.parse((gs.respond({} as never, p as never) as { text: string }).text).error).toBeTruthy()
    const ok = gs.respond({ token: 's3cret' } as never, p as never) as { text: string; jsonp: boolean }
    expect(JSON.parse(ok.text).events).toEqual([{ id: 'x' }])
    const jp = gs.respond({ token: 's3cret', callback: 'cb_1' } as never, p as never) as { text: string; jsonp: boolean }
    expect(jp.jsonp && jp.text.startsWith('cb_1({')).toBe(true)
    const evil = gs.respond({ token: 's3cret', callback: 'alert(1);x' } as never, p as never) as { jsonp: boolean }
    expect(evil.jsonp).toBe(false)
  })
})

describe('Gmail script: a scan with fake Gmail', () => {
  it('reads recent messages, skips your own, saves events', () => {
    const now = Date.now()
    const msg = (id: string, from: string, subject: string, body: string, hoursAgo: number) => ({
      getId: () => id,
      getFrom: () => from,
      getSubject: () => subject,
      getPlainBody: () => body,
      getDate: () => new Date(now - hoursAgo * 3600000),
    })
    const threads = [
      {
        getMessages: () => [
          msg('1', 'Acme <no-reply@greenhouse.io>', 'Thank you for applying to Acme', 'We received your application.', 1),
          msg('2', 'Me <me@x.com>', 'Re: Thank you for applying to Acme', 'thanks for applying', 1),
        ],
      },
      { getMessages: () => [msg('3', 'Globex <careers@globex.com>', 'Update', 'Unfortunately, we will not be moving forward.', 50)] }, // too old for a 2h scan
    ]
    const props = new Map<string, string>()
    const p = {
      getProperty: (k: string) => props.get(k) ?? null,
      setProperty: (k: string, v: string) => void props.set(k, v),
      deleteProperty: (k: string) => void props.delete(k),
    }
    let query = ''
    const g = load({
      GmailApp: { search: (q: string) => ((query = q), threads) },
      PropertiesService: { getScriptProperties: () => p },
      Session: { getEffectiveUser: () => ({ getEmail: () => 'me@x.com' }) },
      console: { log: () => {} },
    })
    expect(g.scan(0 as never)).toBe(1)
    expect(query).toContain('newer_than:1d')
    expect(query).toContain('-from:me')
    const saved = g.loadJson(p as never, 'events' as never, [] as never) as Ev[]
    expect(saved.map((e) => [e.id, e.stage, e.company])).toEqual([['1', 'applied', 'Acme']])
  })
})
