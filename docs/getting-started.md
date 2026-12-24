# Getting started

**Just open the link:** https://sahithi-kanjarla.github.io/JobScoop/

Nothing to download, install or run. No account. It works on a phone and a computer.

1. Open **Profile**. Choose your resume PDF, or fill in the short form.
2. Check every part and tick it. A program read your PDF, so it can be wrong. Nothing is saved before you press **Save**.
3. Say what jobs you want and where.
4. Open a job and press **Tailor and apply**. You get a one-page resume made only from your own facts. No AI needed.

## What is kept where

| What | Where |
|---|---|
| Profile, resume facts, saved jobs, tracker, saved resumes | This browser. Clearing the browser's data deletes them |
| The same things, if you turn on Google Drive | Also a hidden folder in your own Drive |
| An AI key, if you use one | This tab only, or locked with your passphrase ([ai-key.md](ai-key.md)) |
| Your details in the Apply Helper | The extension, in this browser |

JobScoop has no server. The people who run it cannot see any of this. Details: [privacy.md](privacy.md).

## Optional: the Apply Helper extension

It fills Greenhouse, Lever and Ashby forms in Chrome on a computer. You check the form and submit.

1. Open the [releases page](https://github.com/sahithi-kanjarla/JobScoop/releases) and download the Apply Helper zip. If there is none yet, build it as in [apply-helper.md](apply-helper.md).
2. Unzip it into a folder you will keep.
3. In Chrome open `chrome://extensions` and turn on **Developer mode** (top right).
4. Press **Load unpacked** and choose the folder.

Chrome does not update it by itself. For a new version, replace the folder and press the reload arrow.
A copy from a fork does not talk to this site, and this site's zip does not talk to a fork: the address is built in.

## Optional: run your own copy

You need this only for your own company list, or for Telegram alerts.

1. Make a free [GitHub](https://github.com) account. No card.
2. On the [JobScoop repository](https://github.com/sahithi-kanjarla/JobScoop) press **Fork**.
3. In **your fork**: **Settings > Pages > Source: GitHub Actions**.
4. In **your fork**: **Actions**, press the button that enables workflows, open **Fetch jobs and deploy**, press **Run workflow**. The first run takes about half an hour.
5. Your copy is at `https://<your name>.github.io/JobScoop/`.

**Whose computers do the work?** Yours. Workflows in your fork run on your GitHub account, never on the
owner's. GitHub makes them free for public repositories. The owner's site is not affected by anything you do.
GitHub stops timed workflows after 60 days without activity in a repository; press **Enable** to go on.

**Your fork is public.** Never put your resume, `profile.yaml` or a key in it. Alerts use repository
*secrets*, which stay hidden ([alerts.md](alerts.md)).

Google sign-in does not work in a fork until you make your own client ID ([google-sign-in.md](google-sign-in.md)).
More on hosting: [deploy.md](deploy.md).
