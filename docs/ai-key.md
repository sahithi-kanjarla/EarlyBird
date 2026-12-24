# AI, and how safe a key is

JobScoop works fully without AI. If you want it, in this order:

1. **The AI in your browser.** Chrome on a strong desktop computer. No key, nothing sent.
2. **Connect OpenRouter.** You sign in there and press Authorize. No card, no key to copy. JobScoop gets a key of its
   own. OpenRouter's screen suggests an end after 30 days and a limit of $1, for accounts that have credit; leave them.
   JobScoop asks for free models only (about
   20 requests a minute, 50 a day). Their makers may keep what you send.
3. **Paste a key**, under Advanced. Use one with no card behind it.

## Where a key is kept

| | Before | Now |
|---|---|---|
| Normal | Plain text, for ever, readable by every page on `sahithi-kanjarla.github.io` | This tab only. Gone when you close it, unless your browser brings back a closed tab |
| Remembered | | Locked with your passphrase (PBKDF2-SHA-256, 600,000 rounds, AES-256-GCM, from the browser itself) |

An old plain key is moved out of the shared storage the next time you open JobScoop, and the page tells you. Another
page could have read it before, so the safest is to delete that key at the AI service and make a new one.

A key is never in an export, in Google Drive, or sent to the Apply Helper.

## What this does not stop

- **Another page at the same address, in the same tab.** If you go from JobScoop to another project on
  `sahithi-kanjarla.github.io` in the same tab, it could read an open key. A bad page there could also open JobScoop and
  control it. The lock helps against a page you visit later, not against one that is active while the key is open.
- **Guessing.** A bad page can copy the locked key and try passphrases at home. Four random words are out of reach; a
  short one is not.
- **Your browser.** Anyone using it, or an extension allowed on all sites, can see what you see.

A **security policy** in the page blocks code from other places and makes it much harder to send data to unknown
addresses. It is not a wall: the allowed addresses include `script.google.com`, for Gmail tracking. A policy inside
the page (GitHub Pages allows no headers) cannot forbid other sites to frame JobScoop, so JobScoop refuses to start in a
frame. New AI services must be added to `web/site.config.json`; the policy is made from that list.

## Would an address of its own fix the shared storage?

**Yes.** Browsers keep storage apart by address. Free ways, without a card:

| Way | Notes |
|---|---|
| A free GitHub **organization**, for example `jobscoop-app`, with the repository moved there | The address becomes `jobscoop-app.github.io`. Safe as long as no other project is published there. Closest to today |
| Cloudflare Pages or another free host | An address such as `jobscoop.pages.dev`. One more account to look after |
| Buying a domain | Works, but not free |

A free path or folder on the same address does **not** help. What a move needs: the new address in
`web/site.config.json`, in the Apply Helper (so everyone installs it again) and at Google. Saved data does not move by
itself; people export and import it, or use Google Drive sync. Not done now.

Sources, checked 2026-12-24: [OpenRouter sign-in](https://openrouter.ai/docs/guides/overview/auth/oauth) and
[free limits](https://openrouter.ai/pricing), [Chrome's built-in AI](https://developer.chrome.com/docs/ai/prompt-api).
