/**
 * JobScoop Gmail tracker (PRD Phase 9). Runs in YOUR Google account, as you.
 *
 * Every 2 hours it searches recent Gmail for hiring emails, sorts each one into a stage
 * (applied, screening, assessment, interview, rejected, offer) with plain rules, and keeps
 * a short list of events: company, role, stage, date and a link to the email. No email
 * text is kept or sent anywhere. Your JobScoop page reads the list through this script's
 * web-app link, which only answers with your secret token.
 *
 * Setup (docs/gmail.md): paste this file into a new project at script.google.com, run
 * `setup` once and allow access, then Deploy > New deployment > Web app, execute as Me,
 * access Anyone. Run `showLink` and paste the link on JobScoop's Profile page.
 *
 * Limits (consumer accounts, checked 2026-12-22): triggers 90 min/day, Gmail reads
 * 20,000/day, 9 KB per stored value, 500 KB per store. A run takes seconds.
 */

var VERSION = 1
var SCAN_HOURS = 2
var FIRST_SCAN_DAYS = 30
var KEEP_DAYS = 120
var MAX_THREADS = 100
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

/** Timer entry point (every 2 hours). */
function scanRecent() { scan(0) }

/** Run once: makes your secret, sets the 2-hour timer, scans the last 30 days. */
function setup() {
  var props = PropertiesService.getScriptProperties()
  if (!props.getProperty('token')) props.setProperty('token', Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''))
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'scanRecent') ScriptApp.deleteTrigger(t) })
  ScriptApp.newTrigger('scanRecent').timeBased().everyHours(SCAN_HOURS).create()
  scan(FIRST_SCAN_DAYS)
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
    ? { version: VERSION, scanned_at: props.getProperty('scanned_at'), events: loadJson(props, 'events', []) }
    : { error: 'wrong or missing token' }
  var cb = /^[A-Za-z_$][\w$.]{0,60}$/.test(params.callback || '') ? params.callback : ''
  return { text: cb ? cb + '(' + JSON.stringify(body) + ')' : JSON.stringify(body), jsonp: !!cb }
}

function doGet(e) {
  var r = respond((e && e.parameter) || {}, PropertiesService.getScriptProperties())
  return ContentService.createTextOutput(r.text).setMimeType(r.jsonp ? ContentService.MimeType.JAVASCRIPT : ContentService.MimeType.JSON)
}

// For tests (ignored by Apps Script).
if (typeof module !== 'undefined') module.exports = { classify, companyOf, roleOf, senderOf, isAts, rootDomain, saveJson, loadJson, mergeEvents, respond, scan }
