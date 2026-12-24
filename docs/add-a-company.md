# Add a company

On **Startups → All companies we check** (and beside each unknown company in Jobs from email), paste a company's website or careers link.

1. The site looks the company up in our list. If we check it already, it says so.
2. Otherwise the link is saved to your watchlist, in your browser, and a button opens a **filled-in GitHub request**. Press **Create** there. This needs a free GitHub account, and the request is public: it holds only the link and the name.
3. A workflow checks the link and answers on the request within a few minutes: added, already there, or not added and why. A company you add yourself goes on the list at once, and its jobs show up with the next hourly check.
   If its website links a job board under a different name, the answer says so, and you can check
   that it is theirs.
4. A request from anyone else is checked and answered too, but nothing is added until you comment `/add` on it.

## How the workflow stays safe

Anyone can open a request, so its text is treated as hostile (`.github/workflows/add-company.yml`, `pipeline/intake.py`):

- The text is never put in a shell command or an environment variable. Python reads it from the event file and rebuilds one https link from its checked parts. Ports, logins, IP addresses, local names, quotes and shell characters are refused, and so are job boards and social sites.
- The check runs in a job with no write access. Every request it makes, redirects included, must go to a public internet address.
- A second job, with write access, sees only the small result file and validates it again. Text from websites loses its links, markup and @mentions before it goes in a comment.
- A check stops after 10 minutes.

You can also run it by hand: Actions → Add a company → Run workflow, and paste the link. The
answer is in the run's summary.
