"""Record small, real ATS responses as offline test fixtures.

Run: `uv run python -m pipeline.tools.record_fixtures [ats ...]` (default: all)

Each fixture keeps the exact response shape but only a handful of jobs, picked to cover
variety (newest, an internship, one with salary). Re-run when an ATS changes its shape.
"""

from __future__ import annotations

import html
import json
import re
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

import httpx

from pipeline.config import load_settings

FIXTURES = Path(__file__).resolve().parent.parent / "tests" / "fixtures"
KEEP = 5
PAUSE_S = 1.5  # be polite: Lever asks for Crawl-delay 1

GREENHOUSE = "https://boards-api.greenhouse.io/v1/boards/{slug}"
LEVER = "https://api.lever.co/v0/postings/{slug}"
ASHBY = "https://api.ashbyhq.com/posting-api/job-board/{slug}"
KEKA = "https://{slug}.keka.com/careers/api/jobs/default/active"
WORKABLE = "https://apply.workable.com/api/v1/widget/accounts/{slug}"
RECRUITEE = "https://{slug}.recruitee.com/api/offers/"

COMPANIES = {
    "greenhouse": ["stripe", "razorpaysoftwareprivatelimited", "groww"],
    "lever": ["palantir", "cred", "meesho"],
    "ashby": ["openai", "sarvam", "ramp"],
    "keka": ["scimplify", "bondada", "dashtech"],
    "workable": ["seekho", "sakana-ai", "semios"],
    "recruitee": ["bunq", "channable", "lenskartcareers"],
}
MISSING_SLUG = "earlybird-no-such-company-404"
INTERN = re.compile(r"\bintern(ship)?\b|co-?op", re.I)


def pick(jobs: list[dict], date_of, title_of, has_salary) -> list[dict]:
    """Newest jobs first, plus one internship and one with salary if the board has them."""
    by_new = sorted(jobs, key=date_of, reverse=True)
    chosen = by_new[:3]
    for test in (lambda j: INTERN.search(title_of(j)), has_salary):
        extra = next((j for j in by_new if test(j) and j not in chosen), None)
        if extra:
            chosen.append(extra)
    for j in by_new:
        if len(chosen) >= KEEP:
            break
        if j not in chosen:
            chosen.append(j)
    return chosen[:KEEP]


def save(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    path.write_text(text, encoding="utf-8", newline="\n")
    print(f"  wrote {path.relative_to(FIXTURES)}")


def get(client: httpx.Client, url: str, **params) -> httpx.Response:
    time.sleep(PAUSE_S)
    return client.get(url, params=params or None)


def record_greenhouse(client: httpx.Client, slug: str) -> None:
    base = GREENHOUSE.format(slug=slug)
    listing = get(client, f"{base}/jobs").json()
    full = get(client, f"{base}/jobs", content="true").json()
    jobs = pick(
        full["jobs"],
        date_of=lambda j: j["first_published"],
        title_of=lambda j: j["title"],
        has_salary=lambda j: "salary" in (j.get("content") or "").lower(),
    )
    ids = {j["id"] for j in jobs}
    save(
        FIXTURES / "greenhouse" / f"{slug}.json",
        {**listing, "jobs": [j for j in listing["jobs"] if j["id"] in ids]},
    )
    save(FIXTURES / "greenhouse" / f"{slug}.content.json", {**full, "jobs": jobs})
    one = get(client, f"{base}/jobs/{jobs[0]['id']}").json()
    save(FIXTURES / "greenhouse" / f"{slug}.job.json", one)
    save(FIXTURES / "greenhouse" / f"{slug}.board.json", get(client, base).json())


def record_lever(client: httpx.Client, slug: str) -> None:
    jobs = get(client, LEVER.format(slug=slug), mode="json").json()
    save(
        FIXTURES / "lever" / f"{slug}.json",
        pick(
            jobs,
            date_of=lambda j: j["createdAt"],
            title_of=lambda j: j["text"],
            has_salary=lambda j: bool(j.get("salaryRange") or j.get("salaryDescription")),
        ),
    )


def record_ashby(client: httpx.Client, slug: str) -> None:
    data = get(client, ASHBY.format(slug=slug), includeCompensation="true").json()
    jobs = pick(
        data["jobs"],
        date_of=lambda j: j["publishedAt"],
        title_of=lambda j: j["title"],
        has_salary=lambda j: bool((j.get("compensation") or {}).get("summaryComponents")),
    )
    save(FIXTURES / "ashby" / f"{slug}.json", {**data, "jobs": jobs})


def record_keka(client: httpx.Client, slug: str) -> None:
    jobs = get(client, KEKA.format(slug=slug)).json()
    save(
        FIXTURES / "keka" / f"{slug}.json",
        pick(
            jobs,
            date_of=lambda j: j["publishedOn"],
            title_of=lambda j: j["title"],
            has_salary=lambda j: bool((j.get("salaryRange") or {}).get("maximum")),
        ),
    )


def record_workable(client: httpx.Client, slug: str) -> None:
    data = get(client, WORKABLE.format(slug=slug), details="true").json()
    jobs = pick(
        data["jobs"],
        date_of=lambda j: j["published_on"],
        title_of=lambda j: j["title"],
        has_salary=lambda j: False,
    )
    save(FIXTURES / "workable" / f"{slug}.json", {**data, "jobs": jobs})


def record_recruitee(client: httpx.Client, slug: str) -> None:
    data = get(client, RECRUITEE.format(slug=slug)).json()
    offers = pick(
        data["offers"],
        date_of=lambda j: j["published_at"],
        title_of=lambda j: j["title"],
        has_salary=lambda j: bool((j.get("salary") or {}).get("max")),
    )
    for o in offers:
        o["open_questions"] = o.get("open_questions", [])[:1]  # application form: not used
    save(FIXTURES / "recruitee" / f"{slug}.json", {**data, "offers": offers})


# JSON-LD careers pages: fixture file -> page. Railway lists jobs on /careers and puts a
# JobPosting on each job page; Lobox is a jobs platform whose posting names another
# employer (the fetcher must skip it).
CAREERS_PAGES = {
    "railway.careers.html": "https://railway.com/careers",
    "railway.infra-platform.html": "https://railway.com/careers/infra-platform",
    "railway.full-stack.html": "https://railway.com/careers/full-stack",
    "railway.developer-relations.html": "https://railway.com/careers/developer-relations",
    "lobox.agent.html": "https://lobox.com/jobs/job-details/agent",
}


def record_careers_page(client: httpx.Client) -> None:
    for name, url in CAREERS_PAGES.items():
        path = FIXTURES / "careers_page" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(get(client, url).text, encoding="utf-8", newline="\n")
        print(f"  wrote careers_page/{name}")


# Freshteam: robots.txt allows only /jobs, so the list page and its job pages are kept
# (trimmed: scripts and styles dropped, three jobs, descriptions cut). Zoho Recruit: only
# the page's `meta` and `jobs` inputs are kept (the page itself is about 1.7 MB).
FRESHTEAM = {"ninjacart": 3, "kwtsteel": 0, "amberstudent": 0, "_not_found": 0}
ZOHO = {"cheq.zohorecruit.in": 7, "drinkprime.zohorecruit.in": 8}
NO_SCRIPTS = re.compile(r"<script(?![^>]*ld\+json).*?</script>|<style.*?</style>", re.S)


def record_freshteam(client: httpx.Client) -> None:
    folder = FIXTURES / "freshteam"
    folder.mkdir(parents=True, exist_ok=True)
    for slug, keep in FRESHTEAM.items():
        name = MISSING_SLUG if slug == "_not_found" else slug
        page = get(client, f"https://{name}.freshteam.com/jobs").text
        links = sorted(set(re.findall(r'href="(/jobs/([\w-]{6,})/[^"]+)"', page)))[:keep]
        if keep:
            ids = [i for _, i in links]
            page = re.sub(
                r'<li class="heading">.*?</li>',
                lambda m, ids=ids: (
                    m.group(0) if any(f"/jobs/{i}/" in m.group(0) for i in ids) else ""
                ),
                page,
                flags=re.S,
            )
        (folder / f"{slug}.html").write_text(NO_SCRIPTS.sub("", page), "utf-8", newline="\n")
        for path, job_id in links:
            time.sleep(PAUSE_S)
            job = get(client, f"https://{slug}.freshteam.com{path}").text
            blocks = re.findall(r"<script[^>]*ld\+json[^>]*>.*?</script>", job, re.S)
            blocks = [
                re.sub(
                    r'("description"\s*:\s*")(.{1500}).*?(",\s*"datePosted")',
                    r"\1\2\3",
                    b,
                    flags=re.S,
                )
                for b in blocks
            ]
            out = f"<!DOCTYPE html><html><body>{''.join(blocks)}</body></html>\n"
            (folder / f"{slug}.{job_id}.html").write_text(out, "utf-8", newline="\n")
        print(f"  wrote freshteam/{slug} ({len(links)} job pages)")


def record_zoho(client: httpx.Client) -> None:
    folder = FIXTURES / "zoho_recruit"
    folder.mkdir(parents=True, exist_ok=True)

    def attr(value: object) -> str:
        return html.escape(json.dumps(value, ensure_ascii=False)).replace("&quot;", "&#34;")

    for host, keep in ZOHO.items():
        page = get(client, f"https://{host}/jobs/Careers").text
        found = dict(
            (name, json.loads(html.unescape(value)))
            for value, name in re.findall(r'<input type="hidden" value="([^"]*)" id="(\w+)">', page)
        )
        jobs = found["jobs"][:keep]
        for j in jobs:
            j["Job_Description"] = (j.get("Job_Description") or "")[:600]
        meta = {
            k: found["meta"].get(k) for k in ("org_info", "list_url", "page_name", "date_format")
        }
        out = (
            '<!DOCTYPE html><html lang="en"><body>'
            f'<input type="hidden" value="{attr(meta)}" id="meta">'
            f'<input type="hidden" value="{attr(jobs)}" id="jobs"></body></html>\n'
        )
        (folder / f"{host}.html").write_text(out, "utf-8", newline="\n")
        print(f"  wrote zoho_recruit/{host} ({len(jobs)} jobs)")
    gone = get(client, f"https://{MISSING_SLUG}.zohorecruit.in/jobs/Careers").text
    (folder / "_not_found.html").write_text(NO_SCRIPTS.sub("", gone), "utf-8", newline="\n")


def record_edge_cases(client: httpx.Client) -> None:
    """Unknown slugs (404) and an empty board, so fetchers can be tested on them."""
    cases = {
        "greenhouse": f"{GREENHOUSE.format(slug=MISSING_SLUG)}/jobs",
        "lever": f"{LEVER.format(slug=MISSING_SLUG)}?mode=json",
        "ashby": ASHBY.format(slug=MISSING_SLUG),
    }
    for ats, url in cases.items():
        r = get(client, url)
        save(FIXTURES / ats / "_not_found.json", {"status": r.status_code, "body": r.text})
    r = get(client, KEKA.format(slug="earlybird-no-such-company"))
    save(FIXTURES / "keka" / "_not_found.json", {"status": r.status_code, "body": r.text})
    r = get(client, LEVER.format(slug="spotify"), mode="json")
    save(FIXTURES / "lever" / "_empty.json", {"status": r.status_code, "body": r.text})


def main() -> None:
    settings = load_settings()
    recorders = {
        "greenhouse": record_greenhouse,
        "lever": record_lever,
        "ashby": record_ashby,
        "keka": record_keka,
        "workable": record_workable,
        "recruitee": record_recruitee,
    }
    only = set(sys.argv[1:]) or set(recorders)
    pages = {"careers_page": record_careers_page, "freshteam": record_freshteam}
    pages["zoho_recruit"] = record_zoho
    for name in sorted(only & set(pages)):
        only.discard(name)
        agent = {"User-Agent": settings.user_agent}
        with httpx.Client(headers=agent, timeout=60, follow_redirects=True) as client:
            pages[name](client)
    if not only:
        return
    agent = {"User-Agent": settings.user_agent}
    with httpx.Client(headers=agent, timeout=60, follow_redirects=True) as client:
        for ats, slugs in COMPANIES.items():
            if ats not in only:
                continue
            print(ats)
            for slug in slugs:
                recorders[ats](client, slug)
        if only == set(recorders):
            print("edge cases")
            record_edge_cases(client)
        if "recruitee" in only:
            r = get(client, RECRUITEE.format(slug="livestorm"))
            save(
                FIXTURES / "recruitee" / "_not_found.json",
                {"status": r.status_code, "body": r.text},
            )
        if "keka" in only and only != set(recorders):
            r = get(client, KEKA.format(slug="earlybird-no-such-company"))
            body = {"status": r.status_code, "body": r.text}
            save(FIXTURES / "keka" / "_not_found.json", body)
    stamp_path = FIXTURES / "recorded.json"
    stamp = json.loads(stamp_path.read_text(encoding="utf-8")) if stamp_path.exists() else {}
    when = datetime.now(UTC).isoformat(timespec="seconds")
    for ats in only:
        stamp.setdefault("by_ats", {})[ats] = {"recorded_at": when, "companies": COMPANIES[ats]}
    save(stamp_path, stamp)


if __name__ == "__main__":
    main()
