# Tracker and alerts (Phase 8)

## Tracker

The **Tracker** tab has one column per stage: Saved → Applied → Screening → Interview → Offer / Rejected.

- **Saved jobs** show up in Saved on their own. Un-saving a job removes it, but only while it is still in Saved. Anything past Saved is an application and stays.
- **"Did you apply?"** After you click Apply on any job, JobScoop asks when you come back to the tab. "Yes, track it" moves the job to Applied with today's date. It asks only for jobs still in Saved, or not tracked at all.
- **Each item keeps a copy** of the title, company, place and link, so it stays after the job leaves the feed.
- **Follow up.** An application with no change for N days (7 by default, set on the Tracker page) shows in a **Follow up** card on the Overview. The card has a short email draft that uses only the role, company and date you applied; anything else is a `[bracket]`. "Done" waits another N days before asking again.
- **Stored in this browser** (localStorage). Export and Import move it to another browser as a JSON file.

## Telegram alerts (with the site closed)

The fetch-and-deploy workflow (`pages.yml`) now runs **hourly at minute 17**. A run takes about 2 minutes, and Actions is free for public repositories. Right after fetching, it runs `python -m pipeline alerts`, which sends **one message** with up to 5 jobs that are all of these:

- **new**: first seen within the last 2 hours. On a first run, when every job looks new, only the hiring system's own posted date counts (PRD 6.1).
- **posted within 24 hours**, or with no posted date;
- **still live**: it is in this run's feed, which was just fetched from the company's own system;
- **a strong match**: it passes your profile's hard filters and scores at least `ALERT_MIN_SCORE` (default 70; the same score the site shows).

Each job is alerted once. Sent ids are kept in `data/state/alerts.json` on the `data` branch, for 30 days. Between 23:00 and 07:00 India time the message arrives silently.

### Set up (about 5 minutes)

1. In Telegram, message **@BotFather**, send `/newbot`, pick a name, and copy the token.
2. Send your new bot any message, such as "hi". A bot can't message you first.
3. On your computer, get your chat id:

   ```bash
   TELEGRAM_BOT_TOKEN=<token> uv run python -m pipeline alerts --setup
   ```

4. In your GitHub repo, go to Settings → Secrets and variables → Actions → **New repository secret**, and add:
   - `TELEGRAM_BOT_TOKEN`: the token;
   - `TELEGRAM_CHAT_ID`: the number from step 3;
   - `JOBSCOOP_PROFILE`: the whole text of your `profile/profile.yaml`. GitHub stores it encrypted, so it never enters git. The step writes it to a temporary file and deletes it.

   Optional, under **Variables**: `ALERT_MIN_SCORE` (for example `60`) and `JOBSCOOP_SITE` (your site's URL, added as a link at the end of the message).

Without the secrets, the alerts step prints "skipped". It can never block the site deploy.

To try it locally (reads `.env`):

```bash
uv run python -m pipeline alerts --dry-run                 # print what would be sent
uv run python -m pipeline alerts --min-score 50 --dry-run  # see more
```

### How fast

New jobs are found at the next hourly run, so an alert comes **about 0 to 60 minutes after the job appears** in the company's feed, plus GitHub's own schedule delay. That delay is usually a few minutes at minute 17, and can be longer at busy times.

## Browser notifications (with the site open)

Profile → Alerts → **Turn on**, then set the minimum match. When the site loads, or reloads the feed (it does when you come back to the tab after 30+ minutes), it shows one notification for new strong matches, each only once. True push with the site closed would need a push service and a stored subscription, so Telegram covers that case.

## Checked live (2026-12-22)

| What | Result |
| --- | --- |
| `api.telegram.org/bot<token>/getMe` with a fake token | `401 {"ok":false,"description":"Unauthorized"}` (reachable; the token is checked) |
| Bot API docs, `sendMessage` | `chat_id`, `text`, `parse_mode` (HTML), `disable_notification` (silent), `link_preview_options` |
| Bot API docs, `getUpdates` | Returns the updates, with `message.chat.id` for whoever messaged the bot |

A real message needs your bot token, so the "alert within an hour" check happens on GitHub once the secrets are set.
