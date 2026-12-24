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
| 11 | Text on a page or in a job description gives orders to the AI | It is sent as data, with a rule not to follow it. Drafts are checked against your files, and do nothing until you tick them |
| 12 | The AI key leaks | It stays in the web app, for one tab or locked with a passphrase ([ai-key.md](ai-key.md)). It is never sent to the helper, to Google Drive or in an export |
| 13 | Page text runs as code | It is only ever shown as text. The helper's pages allow no outside scripts and no network at all |
| 14 | Personal answers are kept | Questions known as personal or legal, by their words or their list of choices, are never copied; the record says only that you answered. An unusual wording could still be missed |
| 15 | A bad file is imported | Every application in it goes through the same checks as a message |
| 16 | Another tab, or Drive, brings bad data | The same checks as an imported file; nothing is changed when they fail |

## What is left

- **Pages on the same site.** Everything on `sahithi-kanjarla.github.io` shares one browser storage. A bad page
  there could read JobScoop's saved data (projects, applications, an AI key that is open in the same tab), and could open JobScoop and act through it. The
  helper's own details stay safe except for a finished application it could collect before JobScoop does (5), and a swapped resume would show its name in the panel. The cure is an
  address used by JobScoop alone ([free ways](ai-key.md#would-an-address-of-its-own-fix-the-shared-storage)). Until then, publish only pages you trust there.
- **The browser itself.** Anyone who can use your Chrome profile, or another extension allowed on all sites, can
  see what you see.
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
| `externally_connectable` | Only the JobScoop page may send messages |
