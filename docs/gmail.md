# Gmail tracking (Phase 9)

A small Google Apps Script ([`gmail/JobScoop.gs`](../gmail/JobScoop.gs)) runs **in your own Google account**. Every 2 hours it finds hiring emails, sorts them into a stage, and your JobScoop Tracker moves the matching cards.

## What it reads and keeps

- **It reads** emails from the last day (the last 30 on the first run) that mention application, interview, assessment, offer, unfortunately, candidacy or "next steps". It skips your own emails, chats and spam.
- **It keeps** one line per hiring email: company, role (if the email names it), stage, date, the subject, and a link to the email in Gmail. **It never keeps the email text.** The list lives in the script's own storage, in your account, for 120 days.
- **It never sends** anything to anyone. Your JobScoop page asks for the list through the script's web-app link, which answers only with your secret token. Anyone with the full link can read that list, so keep the link private.
- **Rules only, no AI.** A hiring system's sender address, such as Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Workable, Recruitee, Keka, Zoho Recruit, Darwinbox, HackerRank or Calendly, or the company's own domain, plus the wording ("received your application", "schedule an interview", "unfortunately…", "offer letter") decide the stage. Job alerts and newsletters never count as applications.
- **Job alerts are a separate list** (script version 2). See [Job alerts](#job-alerts) below.

## Set up (about 10 minutes)

1. Go to **script.google.com** → **New project**. Delete the sample code and paste all of `gmail/JobScoop.gs`. Name the project "JobScoop".
2. In the function menu, pick **setup** → **Run**. Google asks you to allow access to Gmail (read), script storage and timers. The project is unverified because it's your own, so click "Advanced → Go to JobScoop". Setup makes your secret, adds a timer that runs every 2 hours, and scans the last 30 days.
3. **Deploy → New deployment →** type **Web app**. Set "Execute as" to **Me** and "Who has access" to **Anyone**, then click **Deploy**. "Anyone" lets your JobScoop page call it; the token is what keeps others out.
4. Pick **showLink** → **Run**, and copy the link from the log (`…/exec?token=…`).
5. In JobScoop: **Profile → Gmail tracking**, paste the link, click **Connect**.

To stop it: in Apps Script, open **Triggers** (the clock icon) and delete the timer, or delete the project. Removing the link on the Profile page only stops this browser from reading it.

## Job alerts

LinkedIn, Naukri, Wellfound and similar sites can email you new jobs. The script reads those emails and passes the jobs to JobScoop's **From your alerts** page.

- **It keeps** title, company, place, link, site and date of each job, for 14 days. Never the email text. Links lose everything after the address, because alert links carry codes that sign you in.
- **It never visits the sites.** Neither the script nor JobScoop opens a link; they open only when you click.
- **It reads only alert emails** from LinkedIn, Naukri, Wellfound, Indeed, Instahyre, Hirist, iimjobs, Cutshort, Internshala, foundit, Glassdoor and Work at a Startup. "Your application was sent" and messages from the same sites are not alerts.
- **On the page**, a job that is also on a careers page we check is shown from there, verified. The rest are labelled **Unverified**. For a company we don't know, "Check the company" searches for its careers page and "Add company" takes the link you found and asks for it to be checked. Jobs your profile rules out are folded away, not deleted.

**Already using the script?** Paste the new `gmail/JobScoop.gs` over the old code, run **setup** again, then **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. Your link stays the same. Setting `READ_ALERTS = false` at the top turns alerts off.

### Turning alerts on

One alert per role and place works better than one wide alert. Give every site the Gmail address the script runs in. We could not open these signed-in pages to check, so the names of buttons may differ.

| Site | Steps |
| --- | --- |
| LinkedIn | Jobs → search a role and place → Date posted: Past 24 hours → switch on the alert at the top of the results → Daily, Email |
| Naukri | Search a role with 0 years and your cities → save the search as a job alert → your Gmail address |
| Wellfound | Jobs → set role, Remote or India, company size → save the search → allow email updates |
| Indeed | Search a role and city → sort by date → enter your email in the "new jobs for this search" box |
| Instahyre, Cutshort, Hirist, foundit, Internshala | Fill in roles, places and experience → keep job recommendation emails on in the notification settings |

**Not tested on real emails.** The reader was tested only on 11 invented emails, modelled on how such alerts generally look. 4 of them were written after the rules, and 3 of those 4 passed untouched (the fourth read "at Acme" instead of "Acme", now fixed). Real alerts will look different, so expect missed jobs or a wrong company at first. If a site's jobs don't appear, tell me which site and I'll adjust the rules.

## How the Tracker uses it

| Email | What happens |
| --- | --- |
| A clear email (hiring-system or company sender, company named) about **one** card | The card moves forward (Applied → Screening → Interview → Offer), and the email is added to the card's history. It never moves a card back. A rejection moves any card except an offer to Rejected. |
| An assessment | Shown as Screening, with "Assessment" in the card's history |
| A clear **"application received"** from a company you don't track | A new Applied card, linked to the email. The role reads `[role not in the email]` when the email doesn't name it. |
| Two or more cards for that company, with no role to tell them apart | Waits in **From your inbox** on Overview: pick the card or make a new one |
| A later stage from a company you don't track, or a sender the rules aren't sure of | Waits in **From your inbox** |

Interview, offer and rejection updates also show a browser notification if you turned notifications on (Profile → Alerts). The site checks the link when it opens, when you come back to it after 30+ minutes, and right after you connect.

## Checked (2026-12-22)

| What | Result |
| --- | --- |
| Apps Script quotas (developers.google.com/apps-script/guides/services/quotas) | Triggers 90 min/day, Gmail read 20,000/day, 6 min per run, 9 KB per stored value, 500 KB per store. Long lists are split across values. |
| Content service (guides/content) | Web-app answers redirect to `script.googleusercontent.com`. JSONP is available with a callback and the JavaScript MIME type. |
| Installable triggers (guides/triggers/installable) | `ScriptApp.newTrigger(...).timeBased().everyHours(n)` |
| `GmailApp.search(query, start, max)` | Returns threads; messages give `getFrom`, `getSubject`, `getPlainBody`, `getDate` and `getId` |
| Reading from the browser | The site tries a plain `fetch` first, then falls back to JSONP. Whether the plain fetch passes CORS can only be seen with a real deployment. Either way it works: the JSONP path was tested in Chromium with `fetch` blocked. |

**Not tested here:** the script running in a real Google account, and its rules on a real inbox. The rules are tested on 46 sample emails written for the tests. Five of them were written after the rules, to check they hold up on emails they weren't tuned for, and 4 of the 5 passed untouched. Your first run is the real test: look at "From your inbox" and the card histories, and tell me which emails it got wrong.
