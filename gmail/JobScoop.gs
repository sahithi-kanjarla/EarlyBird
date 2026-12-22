/**
 * JobScoop Gmail tracker (PRD Phase 9). Runs in YOUR Google account, as you.
 *
 * Every 2 hours it searches recent Gmail for hiring emails, sorts each one into a stage
 * (applied, screening, assessment, interview, rejected, offer) with plain rules, and keeps
 * a short list of events: company, role, stage, date and a link to the email. No email
 * text is kept or sent anywhere. Your JobScoop page reads the list through this script's
 * web-app link, which only answers with your secret token.
 *
 * It also reads job alert emails you turned on at LinkedIn, Naukri, Wellfound and similar
 * sites, and keeps title, company, place, link, site and date of each job in a separate
 * list, never mixed with your applications. It only reads your emails: it never opens the
 * links or visits those sites. Set READ_ALERTS to false to turn this off.
 *
 * Setup (docs/gmail.md): paste this file into a new project at script.google.com, run
 * `setup` once and allow access, then Deploy > New deployment > Web app, execute as Me,
 * access Anyone. Run `showLink` and paste the link on JobScoop's Profile page.
 *
 * Limits (consumer accounts, checked 2026-12-22): triggers 90 min/day, Gmail reads
 * 20,000/day, 9 KB per stored value, 500 KB per store. A run takes seconds.
 */

var VERSION = 2 // 2: also reads job alert emails
var SCAN_HOURS = 2
var FIRST_SCAN_DAYS = 30
var KEEP_DAYS = 120
var MAX_THREADS = 100
var READ_ALERTS = true
var FIRST_ALERT_DAYS = 7
var KEEP_ALERT_DAYS = 14
var MAX_ALERT_JOBS = 500
var CHUNK = 8000 // characters per stored value (limit 9 KB)

// Hiring systems that send candidate emails. A match makes an email "high" confidence.
var ATS_DOMAINS = [
  'greenhouse.io', 'greenhouse-mail.io', 'lever.co', 'hire.lever.co', 'ashbyhq.com', 'myworkday.com',
  'myworkdayjobs.com', 'smartrecruiters.com', 'workablemail.com', 'workable.com', 'recruitee.com',
  'keka.com', 'zohorecruit.com', 'zohorecruit.in', 'darwinbox.in', 'darwinbox.com', 'icims.com',
  'taleo.net', 'successfactors.com', 'jobvite.com', 'breezy.hr', 'freshteam.com', 'bamboohr.com',
  'personio.de', 'teamtailor.com', 'rippling.com', 'wellfound.com', 'instahyre.com', 'hirist.com',
  // assessment and scheduling tools that send on a company's behalf
  'hackerrank.com', 'hackerrankforwork.com', 'codility.com', 'hackerearth.com', 'codesignal.com', 'testgorilla.com',
  'mettl.com', 'imocha.io', 'coderbyte.com', 'calendly.com', 'goodtime.io', 'modernloop.io',
]

// Senders and phrases that mean "not about an application of yours".
var NOT_MINE = [
  /jobs?-?(noreply|alerts?|listings)@/i, /@(linkedin|naukri|indeed|glassdoor|monster|foundit|shine|internshala)\./i,
  /job alert/i, /jobs? (you|that) (may|might) (be interested|like)/i, /recommended (jobs|for you)/i,
  /new jobs? (for|matching)/i, /\bnewsletter\b/i, /\bwebinar\b/i, /\bdigest\b/i,
]

// Strongest first: the first stage with a matching phrase wins.
var RULES = [
  ['offer', [/pleased to (extend|offer)/i, /\boffer letter\b/i, /extend (you )?an offer/i, /offer of employment/i, /we('d| would) like to offer you/i]],
  ['rejected', [
    /not (to )?(be )?(moving|move) forward/i, /won'?t be (moving|proceeding)/i, /will not be (moving|proceeding)/i,
    /decided to (pursue|proceed with|move forward with) other/i, /(position|role) has (been|now been) filled/i,
    /not (been )?selected/i, /unable to (offer|move forward)/i, /regret to inform/i,
    /unfortunately,? (we|after|at this time|the)/i, /other candidates whose/i, /no longer (being )?considered/i,
  ]],
  ['interview', [
    /(schedule|book|set up|arrange) (an?|your|the) (\w+ )?interview/i, /interview (invitation|invite|request|confirmation|scheduled)/i,
    /invite you (to|for) (an?|the) (\w+ )?(interview|round)/i, /\b(onsite|on-site|technical|final|hiring manager) (interview|round)\b/i,
    /your interview (with|on|is)/i,
  ]],
  ['assessment', [
    /\b(online|coding|technical) (assessment|test|challenge)\b/i, /\btake[- ]home\b/i,
    /\b(hackerrank|codility|hackerearth|codesignal|testgorilla|mettl|imocha|coderbyte)\b/i, /complete (the|this|an|your) assessment/i,
  ]],
  ['screening', [
    /\b(phone|recruiter|intro|introductory|screening) (call|screen|chat)\b/i, /\bquick (call|chat)\b/i,
    /move(d)? (you )?(forward )?to the next (step|stage|round)/i, /like to (learn|know) more about you/i, /find a time to (talk|chat|connect)/i,
  ]],
  ['applied', [
    /(received|receiving) your application/i, /thank(s| you) for (applying|your application|your interest in)/i,
    /application (has been |was )?(received|submitted)/i, /we('ve| have) received your/i, /you('ve| have) applied/i,
    /application (to|for|at) .{2,60} (is )?(complete|confirmed)/i,
  ]],
]

/** A domain's registrable part: "mail.hire.lever.co" -> "lever.co". */
function rootDomain(domain) {
  var parts = String(domain || '').toLowerCase().split('.')
  var two = parts.slice(-2).join('.')
  if (/^(co|com|org|net|ac)\.(in|uk|jp|au)$/.test(two)) return parts.slice(-3).join('.')
  return two
}

function senderOf(from) {
  var m = String(from || '').match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/)
  var email = (m ? m[2] : String(from || '')).trim().toLowerCase()
  return { name: m ? m[1].trim() : '', email: email, domain: email.split('@')[1] || '' }
}

function isAts(domain) {
  var d = String(domain).toLowerCase()
  return ATS_DOMAINS.some(function (a) { return d === a || d.slice(-a.length - 1) === '.' + a })
}

var GENERIC = /^(gmail|googlemail|outlook|hotmail|yahoo|icloud|proton|protonmail|mail|zoho)\./
var NAME_NOISE = /\b(recruiting|recruitment|recruiter|hiring( team)?|talent( acquisition| team)?|careers?|jobs|team|hr|people|no-?reply|notifications?|via \w+)\b/gi

function clean(s) {
  return String(s || '').replace(/\s+/g, ' ').replace(/^[\s"'“”:,-]+|[\s"'“”.,!:;-]+$/g, '').trim()
}

var END = "(?=[!.,:;\\n]| for | - | – | and | team| is | has | was | on | to |$)"
var NAME = "([A-Z0-9][\\w&.' -]{1,40}?)"
var COMPANY_PATS = [
  // [pattern, subject only?]
  [new RegExp('(?:applying|application|applied|interest) (?:to|at|with|in) ' + NAME + END), false],
  [new RegExp('(?:position|role|opening|job)(?: of [^.\\n]{2,60}?)? (?:at|with) ' + NAME + END), false],
  [new RegExp('(?:interview|offer|opportunity|assessment) (?:at|with|from) ' + NAME + END), false],
  [new RegExp('(?:^|, )' + NAME + ' (?:has invited you|would like you|has decided)', 'm'), false],
  [new RegExp('(?:[Uu]pdate|[Mm]essage|[Nn]ews|[Nn]ote) from ' + NAME + '[!.]?$'), true],
  [new RegExp('^' + NAME + ' (?:[Aa]pplication|[Ii]nterview|[Oo]ffer|[Aa]ssessment|[Oo]nline assessment)\\b'), true],
  [new RegExp('^' + NAME + ' (?:\\||-|–) '), true],
  [new RegExp(' at ' + NAME + '[!.]?$'), true],
]
// Subject starts that are not a company ("Offer letter - Backend Engineer").
var NOT_COMPANY = /^(offer|application|interview|update|next steps?|re|fwd?|regarding|invitation|congratulations|thank|thanks|your|our|the|this|a|an|confirmed|important|reminder|action required)\b/i

/** Company from the subject/body wording, else the sender's name, else their domain. */
function companyOf(subject, body, sender) {
  var texts = [subject, body.slice(0, 600)]
  for (var i = 0; i < COMPANY_PATS.length; i++) {
    for (var j = 0; j < (COMPANY_PATS[i][1] ? 1 : 2); j++) {
      var m = texts[j].match(COMPANY_PATS[i][0])
      if (m && !NOT_COMPANY.test(clean(m[1]))) return clean(m[1])
    }
  }
  var raw = sender.name.replace(/^.*?\b(?:from|at)\s+/i, '') // "Priya from Acme" -> "Acme"
  var name = clean(raw.replace(NAME_NOISE, ' '))
  var brand = rootDomain(sender.domain).split('.')[0]
  if (name && !/^(no|noreply)$/i.test(name) && !(isAts(sender.domain) && name.toLowerCase().indexOf(brand) === 0)) return name
  if (sender.domain && !isAts(sender.domain) && !GENERIC.test(sender.domain)) return brand.charAt(0).toUpperCase() + brand.slice(1)
  return ''
}

/** Role from "for the X role/position", "application for X", "X position". */
function roleOf(subject, body) {
  var text = subject + '\n' + body.slice(0, 800)
  var pats = [
    /for the (?:position of |role of )?([A-Z][\w/&+,.()' -]{2,60}?) (?:role|position|opening|job)\b/,
    /(?:application|applying|applied) (?:for|to) (?:the )?([A-Z][\w/&+,.()' -]{2,60}?) (?:role|position|at|with)\b/,
    /(?:position|role) of ([A-Z][\w/&+,.()' -]{2,60}?)(?=[.,!\n]| at )/,
  ]
  for (var i = 0; i < pats.length; i++) {
    var m = text.match(pats[i])
    if (m) return clean(m[1])
  }
  return ''
}

/**
 * Sort one email. msg: {id, from, subject, body, date (ISO), link}. Returns an event
 * {id, stage, company, role, at, link, confidence, subject} or null when it isn't a
 * hiring email about an application of yours.
 */
function classify(msg) {
  var sender = senderOf(msg.from)
  var subject = String(msg.subject || '')
  var body = String(msg.body || '').slice(0, 4000)
  var head = msg.from + '\n' + subject
  if (alertSite(msg)) return null // a job alert is never about an application of yours
  if (NOT_MINE.some(function (r) { return r.test(head) })) return null
  var text = subject + '\n' + body
  var stage = null
  for (var i = 0; i < RULES.length && !stage; i++) {
    if (RULES[i][1].some(function (r) { return r.test(text) })) stage = RULES[i][0]
  }
  if (!stage) return null
  var company = companyOf(subject, body, sender)
  var ats = isAts(sender.domain)
  var companyDomain = !ats && !GENERIC.test(sender.domain) && company &&
    rootDomain(sender.domain).indexOf(company.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6)) === 0
  return {
    id: msg.id,
    stage: stage,
    company: company,
    role: roleOf(subject, body),
    at: msg.date,
    link: msg.link || '',
    subject: subject.slice(0, 140),
    confidence: company && (ats || companyDomain) ? 'high' : 'low',
  }
}

// ---------------- job alert emails ----------------

// Sites whose alerts are read: their domains, and what the path of one of their job pages
// looks like. Only links on these domains are ever kept.
var ALERT_SITES = [
  { site: 'LinkedIn', domains: ['linkedin.com'], job: /\/jobs\/view\/(?:[\w%-]*-)?(\d{6,})/i },
  { site: 'Naukri', domains: ['naukri.com'], job: /\/job-listings-[\w%-]*?-?(\d{6,})/i },
  { site: 'Wellfound', domains: ['wellfound.com', 'angel.co'], job: /\/jobs\/(\d{4,})/i },
  { site: 'Indeed', domains: ['indeed.com', 'indeed.co.in'], job: null }, // the job is in the query, see jobLink
  { site: 'Instahyre', domains: ['instahyre.com'], job: /\/job-(\d{3,})/i },
  { site: 'Hirist', domains: ['hirist.tech', 'hirist.com'], job: /\/j\/[\w%-]*?-?(\d{4,})/i },
  { site: 'iimjobs', domains: ['iimjobs.com'], job: /\/j\/[\w%-]*?-?(\d{4,})/i },
  { site: 'Cutshort', domains: ['cutshort.io'], job: /\/job\/[\w%-]*?-?([A-Za-z0-9]{6,})\/?$/i },
  { site: 'Internshala', domains: ['internshala.com'], job: /\/(?:internship|job)\/detail\/[\w%-]*?(\d{6,})/i },
  { site: 'foundit', domains: ['foundit.in'], job: /\/job\/[\w%-]*?-?(\d{5,})/i },
  { site: 'Glassdoor', domains: ['glassdoor.com', 'glassdoor.co.in'], job: null },
  { site: 'Work at a Startup', domains: ['workatastartup.com', 'ycombinator.com'], job: /\/jobs\/([A-Za-z0-9]{3,})/i },
]
var ALERT_WORDS = /\b(job alerts?|new jobs?|jobs? (for|matching|in|near|you)|matching (jobs|roles)|recommended|recommendations|opportunit(y|ies) for you|roles? for you|(is|are) hiring|hiring now|daily digest|weekly digest)\b/i
var ALERT_SENDER = /(job-?alerts?|alerts?|jobs?-?(noreply|listings)|recommendations?)[\w.+-]*@/i
// About you, not a list of jobs.
var NOT_ALERT = /\b(your application|you applied|application (was |has been )?(sent|received|viewed|submitted|update)|interview|assessment|offer letter|invitation|message|messaged|viewed your|connection|endorsed|verify|verification|password|otp|invoice|receipt)\b/i
var TITLE_WORD = /\b(engineer(ing)?|developer|programmer|intern(ship)?|trainee|analyst|scientist|architect|manager|associate|designer|consultant|specialist|lead|head|sde|sdet|sre|devops|qa|tester|administrator|executive|officer|founder'?s office|fresher|graduate|researcher|writer|product owner|full[- ]?stack|back[- ]?end|front[- ]?end)\b/i
var NOISE_LINE = /^(easy apply|apply( now)?|view( all)?( jobs?)?|see (all|more)( jobs)?|save( job)?|new|promoted|actively (hiring|recruiting)|be an early applicant|early applicant|hot|urgent(ly hiring)?|quick apply|fast apply|share|details|not interested|unsubscribe|manage (job )?alerts?|company|location|experience|salary|skills?:?|via|at|in|remote ok|verified|this company is|[\W_]*)$/i
var DETAIL_LINE = /(\b\d+\+?\s*(-|–|to)?\s*\d*\+?\s*(yrs?|years?)\b|\bago\b|\bposted\b|just now|₹|\$|€|\blpa\b|\blacs?\b|\blakhs?\b|not disclosed|per (year|month|annum)|\breviews?\b|\balum(ni)?\b|connections?\b|applicants?\b|school|stipend|^\d+(\.\d+)?( ★)?$)/i
var PLACE_WORD = /\b(remote|hybrid|on-?site|work from home|wfh|anywhere|worldwide|india|bengaluru|bangalore|hyderabad|secunderabad|mumbai|pune|gurugram|gurgaon|delhi|ncr|noida|chennai|kolkata|ahmedabad|jaipur|kochi|coimbatore|indore|chandigarh|mohali|thiruvananthapuram|trivandrum|karnataka|telangana|maharashtra|tamil nadu|haryana|united states|usa|united kingdom|london|singapore|dubai|germany|berlin|canada|australia|san francisco|new york|europe|asia)\b/i

function siteOf(domain) {
  var root = rootDomain(domain)
  for (var i = 0; i < ALERT_SITES.length; i++) if (ALERT_SITES[i].domains.indexOf(root) >= 0) return ALERT_SITES[i]
  return null
}

var ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', bull: '•', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', zwnj: '', zwj: '', shy: '' }
function decode(s) {
  return String(s).replace(/&(#x?[0-9a-f]+|\w+);/gi, function (all, e) {
    if (e.charAt(0) !== '#') return ENTITIES.hasOwnProperty(e.toLowerCase()) ? ENTITIES[e.toLowerCase()] : all
    var code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
    return code > 31 && code < 0x10ffff ? String.fromCodePoint(code) : ' '
  })
}

/** An email's HTML as visible lines: [{text, href}], href set for text inside a link. */
function htmlLines(html) {
  var src = String(html || '').slice(0, 400000).replace(/<!--[\s\S]*?-->/g, '').replace(/<(style|script|head|title)\b[\s\S]*?<\/\1>/gi, '')
  var lines = []
  var text = ''
  var href = ''
  function flush() {
    var t = decode(text).replace(/[\s\u00a0\u200b-\u200f\ufeff\u034f]+/g, ' ').trim()
    if (t) lines.push({ text: t, href: href })
    text = ''
  }
  src.split(/(<[^>]*>)/).forEach(function (part) {
    if (part.charAt(0) !== '<') { text += part; return }
    var tag = (part.match(/^<\/?\s*([a-z0-9]+)/i) || [])[1]
    tag = String(tag || '').toLowerCase()
    if (tag === 'a') {
      flush()
      var m = part.charAt(1) === '/' ? null : part.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i)
      href = m ? decode(m[1] || m[2] || '').trim() : ''
    } else if (/^(p|div|br|tr|td|th|table|li|ul|ol|h[1-6]|hr|section|article|center)$/.test(tag)) flush()
  })
  flush()
  return lines
}

/** A plain-text email as the same kind of lines: a "View job: <address>" line gives its link. */
function textLines(body) {
  return String(body || '').slice(0, 200000).split(/\r?\n/).map(function (l) {
    var m = l.match(/https:\/\/[^\s<>()"]+/)
    var t = l.replace(/https?:\/\/\S+/g, ' ').replace(/[<>()]/g, ' ').replace(/\s+/g, ' ').trim()
    return { text: t, href: m ? m[0] : '', only: !!m }
  })
}

/**
 * A job page address that is safe to keep: https, on the site's own domain, and without its
 * query, because alert links carry tokens that sign you in. {url, id} or null.
 */
function jobLink(href, site) {
  var m = String(href || '').match(/^https:\/\/([a-z0-9.-]+)(\/[^?#\s]*)?(\?[^#\s]*)?/i)
  if (!m || site.domains.indexOf(rootDomain(m[1])) < 0) return null
  var path = m[2] || '/'
  if (site.site === 'Indeed') {
    var key = (m[3] || '').match(/[?&](?:jk|vjk)=([0-9a-f]{8,20})(?:&|$)/i)
    return key ? { url: 'https://' + m[1].toLowerCase() + '/viewjob?jk=' + key[1], id: key[1] } : null
  }
  var id = site.job && path.match(site.job)
  if (!id) return null
  if (site.site === 'LinkedIn') return { url: 'https://www.linkedin.com/jobs/view/' + id[1] + '/', id: id[1] }
  return { url: 'https://' + m[1].toLowerCase() + path, id: id[1] }
}

function onSite(href, site) {
  var m = String(href || '').match(/^https:\/\/([a-z0-9.-]+)/i)
  return !!m && site.domains.indexOf(rootDomain(m[1])) >= 0
}

function titleLike(t) {
  return t.length >= 3 && t.length <= 110 && !NOISE_LINE.test(t) && !/^(your|new|top|more|see|view|get|based|because|hi|hello|dear|we|you|jobs?)\b/i.test(t) && !/[!?]$/.test(t) && !/\b(jobs|alerts?)\b/i.test(t)
}

/** Company and place from the lines under a title. "Acme · Pune, India (Hybrid)" is both. */
function companyAndPlace(lines) {
  var company = ''
  var place = ''
  lines.forEach(function (line) {
    line.split(/\s+[·•|]\s+|\s{2,}/).forEach(function (raw) {
      var t = raw.replace(/^(?:(?:company|location)\s*:|at\s)\s*/i, '').replace(/^[\s·•|-]+|[\s·•|-]+$/g, '').trim()
      if (!t || t.length > 90 || NOISE_LINE.test(t)) return
      t = t.replace(/\s+\d(\.\d)?\s*★?\s*(\([\d,.k+ ]+(reviews?|ratings?)?\))?$/i, '') // "Acme 4.1 (120 Reviews)"
      var onlyPlace = !t.replace(new RegExp(PLACE_WORD.source, 'gi'), '').replace(/[^a-z]/gi, '')
      var isPlace = PLACE_WORD.test(t) && !/\b(pvt|private|ltd|limited|inc|llp|technologies|labs|solutions)\b/i.test(t)
      if (!company && !onlyPlace && !DETAIL_LINE.test(t) && !(isPlace && /^location/i.test(raw))) company = t
      else if (company && !place && isPlace && !/\byrs?\b|\byears?\b/i.test(t)) place = t
    })
  })
  return { company: company.slice(0, 80), place: place.slice(0, 80) }
}

/** The site a job alert email is from, or null when the email is not a job alert. */
function alertSite(msg) {
  var sender = senderOf(msg.from)
  var site = siteOf(sender.domain)
  var subject = String(msg.subject || '')
  if (!site || NOT_ALERT.test(subject)) return null
  return ALERT_WORDS.test(subject) || ALERT_SENDER.test(sender.email) ? site : null
}

/**
 * The jobs in one alert email: [{id, title, company, place, link, site, at}]. [] when the
 * email is not a job alert from a known site. msg: {id, from, subject, html, body, date, link}.
 */
function alertJobs(msg) {
  var site = alertSite(msg)
  if (!site) return []
  var jobs = readJobs(htmlLines(msg.html), site)
  if (!jobs.length) jobs = readTextJobs(textLines(msg.body), site)
  return jobs.map(function (j) {
    return {
      id: site.site.toLowerCase().replace(/\W/g, '') + ':' + (j.key || slugOf([j.title, j.company, j.place].join(' '))),
      title: j.title.slice(0, 110), company: j.company, place: j.place,
      link: j.url || msg.link || '', direct: !!j.url, // not direct: the link opens the email
      site: site.site, at: msg.date,
    }
  })
}

function slugOf(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80)
}

function readJobs(lines, site) {
  // A job starts at a linked title: a link to a job page, or a link to the site whose text
  // names a role (alert links often go through a counter that hides the job page).
  var starts = []
  lines.forEach(function (l, i) {
    if (!l.href || !titleLike(l.text)) return
    var link = jobLink(l.href, site)
    var last = starts[starts.length - 1]
    if (link ? last && last.link && last.link.id === link.id : last && last.href === l.href) return // more text of the same card
    if (link || (onSite(l.href, site) && TITLE_WORD.test(l.text))) starts.push({ i: i, href: l.href, link: link })
  })
  return starts.map(function (s, n) {
    var end = Math.min(n + 1 < starts.length ? starts[n + 1].i : lines.length, s.i + 9)
    var rest = lines.slice(s.i + 1, end).map(function (l) { return l.text })
    var first = lines[s.i].text.split(/\s+[·•|]\s+/) // "Backend Engineer · Acme · Pune" on one line
    var got = companyAndPlace(first.slice(1).concat(rest))
    return { title: first[0].trim(), company: got.company, place: got.place, url: s.link && s.link.url, key: s.link && s.link.id }
  }).filter(function (j) { return j.company })
}

/** Plain text: title, company and place are the lines above each job's address. */
function readTextJobs(lines, site) {
  var out = []
  var block = []
  lines.forEach(function (l) {
    var link = l.href && jobLink(l.href, site)
    if (link) {
      if (l.text && !/^(view|see|apply|open)\b/i.test(l.text)) block.push(l.text)
      var i = block.length - 1
      while (i >= 0 && !(titleLike(block[i]) && TITLE_WORD.test(block[i]))) i--
      while (i > 0 && titleLike(block[i - 1]) && TITLE_WORD.test(block[i - 1])) i--
      if (i >= 0) {
        var got = companyAndPlace(block.slice(i + 1))
        if (got.company) out.push({ title: block[i], company: got.company, place: got.place, url: link.url, key: link.id })
      }
      block = []
    } else if (/^[-=_*]{5,}$/.test(l.text)) block = []
    else if (l.text && !l.only) block.push(l.text)
  })
  return out
}

/** One list by job id, first sighting kept, old ones dropped, newest first. */
function mergeAlerts(old, fresh, now) {
  var cutoff = now.getTime() - KEEP_ALERT_DAYS * 86400000
  var byId = {}
  old.concat(fresh).forEach(function (j) {
    if (new Date(j.at).getTime() < cutoff) return
    if (!byId[j.id] || j.at < byId[j.id].at) byId[j.id] = j
  })
  return Object.keys(byId).map(function (k) { return byId[k] }).sort(function (a, b) { return a.at < b.at ? 1 : -1 }).slice(0, MAX_ALERT_JOBS)
}

// ---------------- storage (chunked: 9 KB per value) ----------------

function saveJson(props, key, value) {
  var text = JSON.stringify(value)
  var old = Number(props.getProperty(key + ':n') || 0)
  var n = Math.ceil(text.length / CHUNK) || 1
  for (var i = 0; i < n; i++) props.setProperty(key + ':' + i, text.slice(i * CHUNK, (i + 1) * CHUNK))
  for (var j = n; j < old; j++) props.deleteProperty(key + ':' + j)
  props.setProperty(key + ':n', String(n))
}

function loadJson(props, key, fallback) {
  var n = Number(props.getProperty(key + ':n') || 0)
  if (!n) return fallback
  var text = ''
  for (var i = 0; i < n; i++) text += props.getProperty(key + ':' + i) || ''
  try { return JSON.parse(text) } catch (e) { return fallback }
}

/** Add new events, drop ones older than KEEP_DAYS. */
function mergeEvents(old, fresh, now) {
  var cutoff = now.getTime() - KEEP_DAYS * 86400000
  var byId = {}
  old.concat(fresh).forEach(function (e) { if (new Date(e.at).getTime() >= cutoff) byId[e.id] = e })
  return Object.keys(byId).map(function (k) { return byId[k] }).sort(function (a, b) { return a.at < b.at ? 1 : -1 })
}

// ---------------- Gmail (runs only inside Apps Script) ----------------

var QUERY = '-from:me -in:chats -in:spam (application OR applying OR applied OR interview OR assessment OR offer OR unfortunately OR candidacy OR "next steps")'

var ALERT_QUERY = '-in:chats -in:spam from:(' + ALERT_SITES.map(function (s) { return s.domains.join(' OR ') }).join(' OR ') + ')'

/** Job alert emails of the last day (or `days`): only the jobs' facts are kept. */
function scanAlerts(days) {
  var props = PropertiesService.getScriptProperties()
  var now = new Date()
  var after = now.getTime() - (days ? days * 24 : 24) * 3600000
  var fresh = []
  GmailApp.search('newer_than:' + (days || 1) + 'd ' + ALERT_QUERY, 0, MAX_THREADS).forEach(function (t) {
    t.getMessages().forEach(function (m) {
      if (m.getDate().getTime() < after || !siteOf(senderOf(m.getFrom()).domain)) return
      fresh = fresh.concat(alertJobs({
        from: m.getFrom(), subject: m.getSubject(), html: m.getBody(), body: m.getPlainBody(),
        date: m.getDate().toISOString(), link: 'https://mail.google.com/mail/u/0/#all/' + m.getId(),
      }))
    })
  })
  var jobs = mergeAlerts(loadJson(props, 'alerts', []), fresh, now)
  saveJson(props, 'alerts', jobs)
  console.log('JobScoop: ' + fresh.length + ' jobs in alert emails, ' + jobs.length + ' kept.')
  return fresh.length
}

function scan(days) {
  var props = PropertiesService.getScriptProperties()
  var now = new Date()
  var since = days ? 'newer_than:' + days + 'd ' : 'newer_than:1d '
  var threads = GmailApp.search(since + QUERY, 0, MAX_THREADS)
  var me = (Session.getEffectiveUser().getEmail() || '').toLowerCase()
  var fresh = []
  var after = now.getTime() - (days ? days * 24 : SCAN_HOURS * 3) * 3600000
  threads.forEach(function (t) {
    t.getMessages().forEach(function (m) {
      if (m.getDate().getTime() < after || m.getFrom().toLowerCase().indexOf(me) >= 0) return
      var e = classify({
        id: m.getId(), from: m.getFrom(), subject: m.getSubject(), body: m.getPlainBody(),
        date: m.getDate().toISOString(), link: 'https://mail.google.com/mail/u/0/#all/' + m.getId(),
      })
      if (e) fresh.push(e)
    })
  })
  var events = mergeEvents(loadJson(props, 'events', []), fresh, now)
  saveJson(props, 'events', events)
  props.setProperty('scanned_at', now.toISOString())
  console.log('JobScoop: ' + fresh.length + ' hiring emails in this scan, ' + events.length + ' kept.')
  return fresh.length
}

/** Timer entry point (every 2 hours). Alerts come last: a problem there never stops tracking. */
function scanRecent() {
  scan(0)
  if (READ_ALERTS) scanAlerts(0)
}

/** Run once: makes your secret, sets the 2-hour timer, scans the last 30 days. */
function setup() {
  var props = PropertiesService.getScriptProperties()
  if (!props.getProperty('token')) props.setProperty('token', Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''))
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'scanRecent') ScriptApp.deleteTrigger(t) })
  ScriptApp.newTrigger('scanRecent').timeBased().everyHours(SCAN_HOURS).create()
  scan(FIRST_SCAN_DAYS)
  if (READ_ALERTS) scanAlerts(FIRST_ALERT_DAYS)
  console.log('Done. Now Deploy > New deployment > Web app (execute as Me, access Anyone), then run showLink.')
}

/** After deploying: prints the link to paste on JobScoop's Profile page. */
function showLink() {
  var url = ScriptApp.getService().getUrl()
  if (!url) return console.log('Not deployed yet: Deploy > New deployment > Web app first.')
  console.log('Paste this on JobScoop > Profile > Gmail tracking (keep it private):\n' + url + '?token=' + PropertiesService.getScriptProperties().getProperty('token'))
}

/** Web app: the events, only for the right token. ?callback=name answers as JSONP. */
function respond(params, props) {
  var ok = params.token && params.token === props.getProperty('token')
  var body = ok
    ? { version: VERSION, scanned_at: props.getProperty('scanned_at'), events: loadJson(props, 'events', []), alerts: READ_ALERTS ? loadJson(props, 'alerts', []) : [] }
    : { error: 'wrong or missing token' }
  var cb = /^[A-Za-z_$][\w$.]{0,60}$/.test(params.callback || '') ? params.callback : ''
  return { text: cb ? cb + '(' + JSON.stringify(body) + ')' : JSON.stringify(body), jsonp: !!cb }
}

function doGet(e) {
  var r = respond((e && e.parameter) || {}, PropertiesService.getScriptProperties())
  return ContentService.createTextOutput(r.text).setMimeType(r.jsonp ? ContentService.MimeType.JAVASCRIPT : ContentService.MimeType.JSON)
}

// For tests (ignored by Apps Script).
if (typeof module !== 'undefined') module.exports = { classify, companyOf, roleOf, senderOf, isAts, rootDomain, saveJson, loadJson, mergeEvents, respond, scan, alertJobs, mergeAlerts, jobLink, htmlLines, scanAlerts }
