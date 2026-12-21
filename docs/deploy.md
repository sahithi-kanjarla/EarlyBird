# Putting Earlybird online (free)

## On your laptop

```
uv run python -m pipeline jobs      # fetch jobs into data/jobs.json
cd web
npm install
npm run dev                         # open http://localhost:5173
```

Run the first command again whenever you want fresh jobs, then reload the page.

## GitHub Pages (recommended)

Free for public repositories. No credit card.

1. Create a repository on GitHub and push this project to it.
2. In the repository: **Settings > Pages > Build and deployment > Source: GitHub Actions**.
3. Optional: **Settings > Secrets and variables > Actions > Variables**, add
   `EARLYBIRD_CONTACT` (for example your repo URL). It is added to the User-Agent.
4. **Actions > Deploy to GitHub Pages > Run workflow.**

The workflow fetches fresh jobs, builds the app and publishes it at
`https://<your-user>.github.io/<repo>/`. For now you run it by hand; automatic
runs every 1-3 hours come with the scheduling phase.

What becomes public: the app, the list of companies and the job listings (all already
public on careers pages). Your `profile/` folder and `.env` are never uploaded.

## Vercel (optional)

Vercel's free Hobby plan needs no credit card. It hosts the app; the job data still
comes from GitHub Pages.

1. Deploy to GitHub Pages first (above).
2. On vercel.com: **Add New > Project**, import the repository.
3. Root directory: `web`. Framework: Vite. Build command: `npm run build`.
   Output directory: `dist`.
4. Environment variable: `VITE_JOBS_URL` =
   `https://<your-user>.github.io/<repo>/data/jobs.json`.
5. Deploy.

## Phones

The app works on phone screens: the side menu becomes a bottom bar. Open the GitHub
Pages URL on your phone and use "Add to Home screen" to keep it one tap away.
