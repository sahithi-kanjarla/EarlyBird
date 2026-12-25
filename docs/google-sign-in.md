# Google sign-in and Drive

Optional. Without it the site works fully and shows no Google button.

## For the owner: do this once (about 10 minutes, free, no card)

You make a **client ID**. It is a public name tag for the site, not a password. If Google asks for a card or
billing, stop: it is not needed.

1. Open https://console.cloud.google.com and sign in. Accept the terms if asked.
2. At the top, click the project name, then **New project**. Name: `JobScoop`. **Create**. Then select it at the top.
3. In the search box type `Google Drive API`, open it, press **Enable**.
4. In the search box type `Google Auth Platform`, open it, press **Get started**.
   - App name: `JobScoop`.
   - User support email: **people who sign in can see this address.** It offers your own address or a Google
     Group you manage. Make a group first if you do not want yours shown.
   - Audience: **External**.
   - Contact email: yours. Only Google uses it.
   - Agree, then **Create**.
5. On the left, **Branding**. Home page: `https://sahithi-kanjarla.github.io/JobScoop/`. Privacy policy:
   `https://sahithi-kanjarla.github.io/JobScoop/#/privacy`. Authorized domain: `sahithi-kanjarla.github.io`. Do not
   add a logo. **Save**.
6. On the left, **Data Access**, then **Add or remove scopes**. In the box for adding by hand paste
   `https://www.googleapis.com/auth/drive.appdata`, press **Add to table**, **Update**, **Save**. It must appear under
   "non-sensitive". Add nothing else.
7. On the left, **Clients**, then **Create client**.
   - Type: **Web application**. Name: `JobScoop site`.
   - Authorized **JavaScript origins**: `https://sahithi-kanjarla.github.io` (no `/JobScoop`, no `/` at the end).
   - Authorized redirect URIs: leave empty.
   - **Create**. Copy the **Client ID**; it ends in `.apps.googleusercontent.com`. If a **client secret** is shown,
     ignore it. Never put it anywhere in this project.
8. On the left, **Audience**, then **Publish app**, **Confirm**. It must say **In production**. In "Testing" only
   people you list can sign in, at most 100, and they are signed out every 7 days.
9. On GitHub open [`web/site.config.json`](../web/site.config.json), press the pencil, and paste the ID between
   the quotes: `"googleClientId": "….apps.googleusercontent.com"`. Commit. A few minutes later **Set it up** shows
   on the Profile page.
10. Try it on your laptop and your phone with one account. Google can take some minutes, sometimes a few hours, to
    accept a new client.

To switch it off, make the value `""` again. Names of buttons at Google change now and then.

| Google says | Fix |
|---|---|
| `origin_mismatch` | Step 7: the origin is exactly `https://sahithi-kanjarla.github.io` |
| `access_denied`, "has not completed verification" | Step 8: publish the app |
| Drive API "has not been used" or "disabled" | Step 3, in the same project |

A fork needs its own client ID, and its own address in `"site"` in the same file. The ID is ignored at any other address.

## How it was chosen (checked 2026-12-24)

| Question | Answer |
|---|---|
| Smallest permission | `drive.appdata`: "See, create, and delete its own configuration data in your Google Drive". A hidden folder only this app can open. The other small one, `drive.file`, puts visible files in Drive |
| Google's review | Google lists `drive.appdata` as [non-sensitive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), so there is no review of the permission. Only showing the app's name and logo needs [brand verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview); without it people see the site's address |
| User limit | [Testing](https://support.google.com/cloud/answer/15549945): 100 listed people, 7 days. In production: the 100-user cap is described for [sensitive or restricted permissions](https://support.google.com/cloud/answer/7454865), which we do not ask for |
| Page without a server | Google's [token model](https://developers.google.com/identity/oauth2/web/guides/use-token-model): a pass for about an hour, asked for with a click, and no refresh token. So "Continue" is needed about once an hour |
| Cost | The Drive API's standard tier is [free and never billed](https://developers.google.com/workspace/guides/quota-pricing). Paid higher limits start on 2027-04-01 and only for projects that sign up |

Google's pages were read through web search, because this cloud could not open them directly. The permission, the
calls and the browser access rules (CORS) were checked against Google's live API description and servers.

## How two devices stay in step

- Everything is split into small parts: each job, each note, your profile, your resume facts. Each part counts the changes
  every device made, so the clocks do not matter.
- Different parts changed on two devices: both changes are kept. The same job or list: joined. The same single
  line, such as your lowest pay: one is kept and the other text is shown on the
  Profile page. When a browser joins for the first time, what is already in Drive is kept. Both notes are kept.
- A change beats a deletion.
- A sync never overwrites a file. It writes a new one, then deletes those it has read. Two devices saving in the same
  second leave two files, and the next sync joins them.
- Several tabs share one copy: each takes over what another stored, and a sync always reads what is stored.
- A pass is used only for the account that is signed in. On a shared computer you are asked before data goes to another account.
- If a browser suddenly has none of its jobs, that counts as a cleared browser, not as deletions.
- If the Drive copy is deleted, other devices stop and ask. They never put it back by themselves.
- Never sent: the AI key, the Gmail link, Google's pass, hidden jobs and what was learned from them.

Code: `web/src/lib/` `google.ts` (sign-in), `drive.ts` (calls), `syncDoc.ts` (joining), `sync.ts`, `useSync.ts`.
