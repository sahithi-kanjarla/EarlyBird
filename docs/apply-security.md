# Apply Helper: what could go wrong, and what stops it

The helper holds your details, resume and answers, and works on pages made by others. Nothing here
needs a server; there are no analytics and no remote code.

| # | Threat | What stops it |
|---|---|---|
| 1 | Another website sends the helper messages | Chrome delivers messages only from the address in the manifest. The helper then checks the sender's address, folder, tab and that it is not inside a frame |
| 2 | Another page on `sahithi-kanjarla.github.io` does it | Same checks on the `/JobScoop/` folder. **Not complete**, see below |
| 3 | A fake extension pretends to be the helper | The site sends only to the helper's fixed id, and checks every field of the reply |
| 4 | A strange or huge message | `shared/messages.ts` accepts exact fields, types and sizes only. Files must be PDFs with safe names |
| 5 | The site is tricked into reading your details from the helper | No message returns your settings or saved answers. A finished application is handed over once, for your Tracker: it holds what was on that form and the resume you sent |
| 6 | One job's resume goes to another job | The address must name the same job. It is checked when choosing the file, and again in the page right before attaching |
| 7 | A job page reads your profile | The page sees only what is typed in its form. The helper runs in Chrome's isolated world; its storage is closed to page code |
| 8 | A page tricks the helper into clicking | The helper has one click function, which refuses submit buttons, links and anything named submit or apply |
| 9 | Hidden boxes collect data | Boxes a person cannot see are skipped |
| 10 | Passwords and email codes | Those boxes are skipped before anything is read. No message, storage key or screen has a place for them |
| 11 | Text on a page or in a job description gives orders to the AI | It is sent as data, with a rule not to follow it. Drafts are checked against your files: one that claims more is not put on a form. The others go into empty boxes of a form you opened, marked yellow, and are never sent by themselves |
| 12 | The AI key leaks | It stays in the web app, for one tab or locked with a passphrase ([ai-key.md](ai-key.md)). It is never sent to the helper, to Google Drive or in an export |
| 13 | Page text runs as code | It is only ever shown as text. The helper's pages allow no outside scripts and no network at all |
| 14 | Personal answers are kept | Questions known as personal or legal, by their words or their list of choices, are never copied; the record says only that you answered. An unusual wording could still be missed |
| 15 | A bad file is imported | Every application in it goes through the same checks as a message |
| 16 | Something starts auto apply without you | Turning it on, Start and Stop exist only in the helper's own window. A message can only put a list there |
| 17 | Submit is pressed when it should not be | That code is one file (`submit.ts`), put into a page only by the auto apply window. It checks the job, answers, captcha and button once more in the same step as the press |
| 18 | The same application goes out twice | It is written down before the press. Any earlier try, clear or not, blocks the job for good |
| 19 | A page pretends the form was sent, or not | "Sent" needs the form gone and new words that say so. Anything else is "unclear" and waits for you |
| 20 | "I'll review and submit" submits anyway | That way and all code it uses has no part that can press Submit; a test checks what gets built. The choice starts at "review" for every group |
| 21 | The helper gets a whole hiring system's addresses | Keka and Zoho give each company its own. Chrome asks for the one address of a job you ticked, when you press Start |
| 22 | Another tab, or Drive, brings bad data | The same checks as an imported file; nothing is changed when they fail |
| 23 | An AI draft is sent without being read | "Submit for me" never uses drafts, only answers you saved or approved, and stops at a required question without one. A draft never replaces what is in a box |
| 24 | The site changes your details in the helper | A message can fill boxes that are still empty, and update the two course dates. It cannot change or read anything else |

## What is left

- **Pages on the same site.** Everything on `sahithi-kanjarla.github.io` shares one browser storage. A bad page
  there could read JobScoop's saved data (projects, applications, an AI key that is open in the same tab), and could open JobScoop and act through it. The
  helper's own details stay safe except for a finished application it could collect before JobScoop does (5), and a swapped resume would show its name in the panel. The cure is an
  address used by JobScoop alone ([free ways](ai-key.md#would-an-address-of-its-own-fix-the-shared-storage)). Until then, publish only pages you trust there.
- **The browser itself.** Anyone who can use your Chrome profile, or another extension allowed on all sites, can
  see what you see.
- **A dishonest job page** can still lie, for example show "Thank you" without keeping your application.
- **Text next to the Submit button** can be an agreement ("by applying you accept…"). Auto apply cannot judge it; the window says so before you turn it on.
- **The job site** gets what is typed, sometimes before Submit.
- **Your exported file** is not locked. Keep it private.

## Permissions

| Permission | Why |
|---|---|
| `activeTab` | Read a page after you click the icon on it |
| `scripting` | Fill the form |
| `sidePanel` | Show the panel |
| `storage` | Keep your details in this browser |
| Greenhouse, Lever and Ashby addresses | Their forms only |
| One Keka or Zoho Recruit company address (optional) | Fill that company's form in a group. Never asked for all at once. On Keka that address is also where its staff log in, so remove it later under the helper's **Site access** if you like |
| `externally_connectable` | Only the JobScoop page may send messages |

## Reviewed

A security review on 2026-12-24 found six gaps, all fixed, each with a test (`extension/tests/review.test.ts` and
`auto.test.ts`): look-alike questions such as C++ and C#, work-permission answers reused in another country, Submit after
the resume was gone, code boxes named only by a title, short personal questions such as "DOB", and wording here.

A second review the same day covered the group window, Keka and Zoho Recruit, resume rules and old files. It found no way for
"I'll review and submit" to submit. It found four gaps in what gets saved (another job's answers, a later resume, and drafts or
imports replacing what was sent) and four smaller ones. All are fixed, with tests.
