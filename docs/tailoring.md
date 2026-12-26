# Resume tailoring, cover letter and outreach (Phase 7)

## Your files (in `profile/`, gitignored)

| File | What it holds |
| --- | --- |
| `projects.yaml` | The project bank: education, skills by group, short factual summaries, experience and projects (tech, `fits`, raw bullets with real numbers), achievements. The only source of facts. |
| `resume-template.tex` | Your real resume. Everything above the first `\section*` (packages, margins, macros, header) is kept byte for byte. It must define `\entry{org}{dates}{role}{location}` and `\link{url}{text}`. |
| `writing-rules.md` | For example "No em dashes or en dashes" and "Never use: passionate, ...". |

Copy `profile.example/` to start. Outputs go to `profile/tailored/<company>-<role>/`.

## Three ways to run it

```bash
uv run python -m pipeline tailor --job "lever:Sprinto:<id>"           # a job from the feed
uv run python -m pipeline tailor --jd jd.txt --title "AI Engineer" --company "Acme"
uv run python -m pipeline serve                                        # Tailor button, local
```

**On the public site.** On the Profile page, choose your resume PDF or fill in the form, then check every part. The PDF is read in the browser by rules (`web/src/lib/resumeText.ts`, `resumeDraft.ts`), not by AI. If you keep files, **Import or export files** still takes `profile.yaml`, `projects.yaml` and `resume-template.tex` together. All of it stays in that browser. Then **Tailor resume** works on any job ([apply-helper.md](apply-helper.md)). It first reads the full
description from the hiring system, when that is Greenhouse, Lever or Ashby:

- **Without AI** (`web/src/lib/tailorRules.ts`): the same choices as below, using your own bullets word for word. The page is estimated from your template's paper, margins and font size, then cut or filled to one page.
- **With AI** (optional, `web/src/lib/byok.ts`): the browser's own AI, or a service the browser calls directly with your key ([ai-key.md](ai-key.md)). It rewords bullets in the job's terms and writes a fresh summary and letters. Every line is checked against your files.

**The PDF.** The site makes a real one-page PDF itself (`web/src/lib/resumePdf.ts`, with
[pdf-lib](https://github.com/Hopding/pdf-lib), MIT). The text can be selected and read by hiring systems. It looks
close to the LaTeX one, not the same: Times instead of Latin Modern. Lines are measured with the code that
draws them, so it cannot run onto a second page. The name and contact line come from your template, or from
your profile when you have no template. Letters the font lacks (like Hindi) are listed on the screen, not dropped quietly.
Sample with made-up data: [samples/tailored-resume.pdf](samples/tailored-resume.pdf). "Open in Overleaf" is still there.

## How it decides

1. **Read the job.** It finds the skills the job names, using the 85 shared rules in `data/match_rules.json` plus your bank's own terms (tech and `fits`), in the job's spelling. Lines under "Requirements" are must-haves and lines under "Nice to have" count less. It also reads any "N+ years" requirement. For feed jobs, the saved description is only a snippet, so the full one is fetched from Ashby, Lever or Greenhouse.
2. **Pick.** Projects are scored by matched skills (weighted) and `fits` found in the job. It keeps the top 2, adds a 3rd if it scores at least half of the best, and a 4th if it scores at least 80%. Experience marked `always` is always kept, and `when_relevant` entries are kept only when the job mentions one of their `when` words. Bullets are ordered by relevance (up to 4 each). Skills go job-named first, in the job's spelling only when it is the same skill ("Postgres", "PostgreSQL"). A job that says "Pinecone" does not turn your "Vector databases" into Pinecone. The rest appear only if a chosen entry uses them. The summary is the bank pitch that best fits.
3. **AI (optional).** One call rewords the chosen bullets and writes a fresh summary. Each line is checked: a number, skill, tool or name that isn't in that bullet or its entry's tech, a bigger claim ("led", "senior", "award", "in production") than it makes, a dash, a banned word, or a much longer line, and the bank's own wording stays. Refused lines are listed.
4. **One full page** (`pipeline/tailor/fit.py`, `web/src/lib/onePage.ts`). The PDF is measured: how many pages, and how far down the last one goes. Too long: the least useful line goes, again and again, until it fits (optional achievements, extra bullets, extra projects, then the least related jobs). Too short: more of your own material is added, best first (more bullets, other projects, achievements, skills). When your files run out before the page is about 75% full, it says so; nothing is padded. In the browser's PDF, a page that is not full is then opened up: more space between parts and lines, and letters up to 11pt instead of 10. The LaTeX version keeps the spacing of your template.
5. **Note (3 lines):** the projects chosen and why; the keywords covered (and the ones you have but left off); the must-haves you don't meet, plus skills the job names that aren't in your profile.
6. **Letters.** The cover letter, cold email and LinkedIn note (300 characters or less) use the summary and the strongest bullets. The company hook comes only from `data/startups.json` (a funding round) or `data/news.json` (a headline), with its source and date. Otherwise it stays a `[hook: ...]` gap. If an AI is set it smooths the letters, under the same fact check.

## Checked live (2026-12-22)

| What | Result |
| --- | --- |
| Ashby `posting-api/job-board/{slug}` | `jobs[].descriptionPlain` (full text) |
| Lever `v0/postings/{slug}/{id}` | `descriptionPlain`, `lists[]`, `additionalPlain` |
| Greenhouse `v1/boards/{slug}/jobs/{id}` | `content` (escaped HTML, full text) |
| Overleaf `https://www.overleaf.com/docs` | A form POST with `encoded_snip`, `snip_name` and `engine=pdflatex` opens a new project (from overleaf.com/devs) |
| Groq, Google Gemini (OpenAI-compatible), OpenRouter | All answer browser preflight requests with CORS allowed, so a browser can call them with the user's key |
| Tectonic | Its downloads (GitHub releases, package relay) are blocked in this cloud. Tested with pdflatex from apt. Locally, either one works. |

## Real run (2026-12-22, rules only)

| Job | Projects picked | Must-haves not met |
| --- | --- | --- |
| Outset, Frontend Software Engineer | DoodleDance, Analyst Studio, Trigger Atlas | Next.js, GraphQL, 3+ years |
| GatherHQ, Founding Growth Engineer, Agents | Tribunal, SafeWrite MCP, HemoLink | none (Google Cloud named) |
| Sprinto, Full-Stack Engineer | DoodleDance, Chemical Parameter Visualizer, Trigger Atlas | MongoDB, Next.js, GraphQL, 2+ years |
| Turing, Principal AI Engineer | Analyst Studio, Tribunal, SafeWrite MCP | System design, 8+ years |

Every resume compiled to one page, cutting 0 to 3 lines.

## Page test (2026-12-24, made-up profiles, pdflatex)

| Profile | Before | Now, with LaTeX | Now, in the browser (3 templates) |
| --- | --- | --- | --- |
| Sparse: 1 project | 1 page | 1 page, about 30% full, and it says so | 1 page |
| Normal: the example files | 1 page, about half empty | 1 page, 72-73% full: everything in the files is used | 1 page |
| Very long: 9 jobs, 20 projects | **2 pages** | 1 page, 95-96% full | 1 page, 83-96% full |

All 24 browser results (4 profiles, 2 jobs, 3 templates) compiled to exactly one page.

## Your own rules, and the one-page test (2026-12-24)

**My resume rules** keeps entries on or off and orders or hides sections (`web/src/lib/resumeRules.ts`). The real PDF was
measured for 4 made-up profiles (one project, normal, very long, very long lines) with 4 sets of rules: 16 of 16 were
exactly one page, with nothing outside it.

Weak spots: see [weaknesses.md](weaknesses.md).
