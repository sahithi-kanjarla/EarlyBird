# Third-party code and data

Code or data adapted from other projects is listed here with its license.
Reference repos studied for ideas only are listed in `docs/research.md`.

## Data

- **What:** company names and job board ids in `data/companies.yaml` that carry the source
  `career-ops` (read at run time by `python -m pipeline discover`, then checked by us)
- **From:** career-ops employer registry, https://github.com/santifer/career-ops/tree/main/employers
  (licensor and database maker: Santiago Fernández de Valderrama)
- **License:** CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
- **Changes:** we keep only Greenhouse, Lever, Ashby and Keka boards, drop retired rows,
  check each board live and confirm it against the company's website before use.

- **What:** company names and job board ids in `data/companies.yaml` that carry the source
  `briansjobsearch` (read at run time by `python -m pipeline discover`, then checked by us)
- **From:** Board catalog derived from Brian's Job Search MCP by Brian Batt,
  https://github.com/elearningplugins/briansjobsearch-mcp, https://briansjobsearch.com
- **License:** CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
- **Changes:** we keep only the Oracle and Zoho Recruit boards and the boards it places in India,
  rewrite the board ids in our own form, and list a company only after reading its board live.
  Its profile data comes partly from MIT-licensed projects, named in that repo's
  `THIRD_PARTY_NOTICES.md`.

Common Crawl's URL index and Hacker News (via the HN Search API by Algolia) are read
only to find job board links; nothing from them is copied into the repo.

## Code

No third-party code has been copied into this repo yet.

When something is added, list it as:

- **What:** file(s) in this repo
- **From:** project and URL
- **License:** SPDX id (only MIT, Apache-2.0 or similar permissive licenses; never AGPL)
- **Changes:** what we changed

## Libraries in the web app

Used as published packages, not copied into the repo.

- **pdf-lib** 1.17.1, https://github.com/Hopding/pdf-lib, MIT: makes the resume PDF in the browser.
- **pdfjs-dist** 6, https://github.com/mozilla/pdf.js, Apache-2.0: reads the words of a resume PDF in the browser.
