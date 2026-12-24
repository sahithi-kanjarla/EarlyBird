# Handoff: sign-in, key safety and setup (paused 2026-12-24)

Delete this file before the pull request is opened. Branch: `claude/confident-shannon-ek3bas`. No pull request yet.

## Done
- Resume from a PDF or a form, every part checked before saving. No AI. Old files still import.
- Google Drive sync (hidden app folder), hidden until `web/site.config.json` has a client ID.
- AI key: this tab only, or locked with a passphrase; old plain keys are moved. Browser AI, OpenRouter connect,
  paste under Advanced.
- Security policy in the built page; the Gmail script's answer runs in a sandboxed frame.
- Guide and Privacy pages; `docs/` getting-started, privacy, google-sign-in, ai-key; README.
- Search of every branch's history for keys: none found. Finding: older commits show the owner's own email as author
  (docs/weaknesses.md, Privacy).

## Checked
- 335 web tests, lint and build passed. After that only one code comment and docs changed.
- The extension's flow test passed against the first full build, before the last small text and policy changes.
- Real browser, phone and desktop width, fake Google and fake OpenRouter: `web/e2e/new-person.cjs`; Gmail bridge:
  `web/e2e/gmail-bridge.cjs`. Google's real library opens its window under the policy; no real account was used.
- OpenRouter's connect settings were read in its own docs.

To run the browser checks: build in `web/` with `VITE_GOOGLE_CLIENT_ID=123-fake.apps.googleusercontent.com npx vite build
--outDir <folder>`, then `node e2e/new-person.cjs <folder> <screenshot folder>` and `node e2e/gmail-bridge.cjs <folder>`
(Playwright must be installed). These two scripts were copied here from a scratch folder and not run again from here.

## Left
1. **The independent security review was stopped before it reported. Run it again** on `git diff origin/main...HEAD`: key and
   token leaks, data loss in sync (several tabs, account change, delete everything, edits during a sync), page
   security, OAuth, encryption, true statements in Privacy, slow patterns in `resumeDraft.ts`, resume form keeping old data.
2. Fix what it finds, with tests.
3. Merge the newest `main` (other sessions change `vault.ts`, `tracker.ts`, `App.tsx`, `routes.ts`), then run all tests, builds,
   the extension's browser and flow tests, and both browser checks.
4. Open one pull request with the screenshots in `docs/images/setup/` (made-up data). Tell the session that owns workflows: on a
   version tag, run `npm ci && npm run build` in `extension/`, zip `dist` as `jobscoop-apply-helper.zip` and attach
   it to the GitHub release. The guide already points to the releases page.
5. Owner, once: `docs/google-sign-in.md`.
