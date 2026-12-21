# CLAUDE.md: standing rules for this repo

Read `PRD.md` before any work. It is the source of truth for what we are building and in what order.

## How we work
- Build **one phase at a time**, in the order given in `PRD.md`. Never start the next phase on your own.
- At the start of a phase: read the phase section, research what it needs (docs, live endpoints, reference repos), then post a short plan (files you will create, decisions, open questions) and wait for my OK.
- At the end of a phase: run the tests, run the feature for real, then give me a summary: what was built, how to run it, how to test it, what is still weak. Then stop.
- Prefer small, working steps over big rewrites. Commit after each working step with a clear message.
- If something in the PRD is wrong or impossible, say so and propose an alternative instead of quietly changing it.

## Hard rules
- **Free only.** No paid APIs, no paid hosting, no services that need a credit card. If a free tier has limits, design around them (batching, caching, fallbacks).
- **Careers pages, not job boards.** Jobs shown to users come only from a company's own hiring system or careers site. Job boards may only be used to *discover* companies (official APIs only).
- **Verify before you code.** Before writing a fetcher, call the real endpoint with a real company and check the response shape and field names. Never trust remembered API details.
- **Be polite to websites.** Respect robots.txt, set a clear User-Agent (`Earlybird/<version>`; a contact address is optional and comes from `EARLYBIRD_CONTACT` in `.env`, empty by default), rate limit, cache, retry with backoff. Never scrape LinkedIn, Naukri, Indeed or anything behind a login.
- **No invented facts.** Anything generated for the user (resume, cover letter, email) uses only facts from their profile files. Missing facts are shown as gaps or `[brackets]`, never made up.
- **No secrets or personal data in git.** API keys live in `.env` (gitignored). The user's real profile, projects and resume live in `profile/` (gitignored); only `profile.example/` is committed.
- **AI is pluggable.** All LLM calls go through one small client module that speaks the OpenAI-compatible API, with provider, model and key from config. No provider is hardcoded. Most of the pipeline must work with no AI at all.
- **Licenses.** Reference repos are for ideas. Do not copy code from AGPL projects (for example AienTech/dossier, AIHawk, Firecrawl's server). Code from MIT or Apache projects may be adapted only with attribution in `THIRD_PARTY.md`.

## Code style
- Python 3.11+ for the data pipeline (`pipeline/`), typed, with `ruff` and `pytest`.
- TypeScript + React + Vite + Tailwind for the web app (`web/`).
- Every fetcher has a recorded-fixture test, so tests run offline.
- Keep functions small and names plain. Add a short docstring for anything non-obvious.
