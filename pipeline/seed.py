"""Build `data/companies.yaml` from YC's hiring list and a hand-made starter list.

A company is added when its own website links to a Greenhouse, Lever or Ashby board.
With `--guess`, companies with no link get a slug guess (company slug, domain name);
a guessed board is kept only if its jobs mention the company's domain, and even then it
is marked not linked (so its jobs show unverified).
Anything doubtful goes to `data/companies_review.yaml` for a human to check.
"""

from __future__ import annotations

import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

import yaml

from pipeline.companies import SUPPORTED, load_companies, save_companies
from pipeline.http import PoliteClient
from pipeline.links import domain_of, find_board
from pipeline.models import Company

YC_HIRING = "https://yc-oss.github.io/api/companies/hiring.json"
GUESS_URLS = {
    "greenhouse": "https://boards-api.greenhouse.io/v1/boards/{s}",
    "lever": "https://api.lever.co/v0/postings/{s}?mode=json",
    "ashby": "https://api.ashbyhq.com/posting-api/job-board/{s}",
}


@dataclass
class Candidate:
    name: str
    website: str
    sources: list[str]
    slug_hints: list[str] = field(default_factory=list)
    team_size: int | None = None
    stage: str | None = None
    location: str | None = None


@dataclass
class SeedReport:
    linked: list[Company] = field(default_factory=list)
    guessed: list[Company] = field(default_factory=list)
    review: list[dict] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)


def yc_candidates(client: PoliteClient) -> list[Candidate]:
    rows = client.get(YC_HIRING).json()
    out = []
    for r in rows:
        if not r.get("website") or r.get("status") not in (None, "Active"):
            continue
        size = str(r.get("team_size") or "")
        out.append(
            Candidate(
                name=r["name"],
                website=r["website"],
                sources=[f"yc:{r.get('batch', '')}".rstrip(":")],
                slug_hints=[r["slug"]] if r.get("slug") else [],
                team_size=int(size) if size.isdigit() else None,
                stage=r.get("stage") or None,
                location=r.get("all_locations") or None,
            )
        )
    return out


def curated_candidates(path: Path) -> list[Candidate]:
    rows = yaml.safe_load(path.read_text(encoding="utf-8")) or []
    return [
        Candidate(
            name=r["name"],
            website=r["website"],
            sources=["curated"] + ([f"region:{r['region']}"] if r.get("region") else []),
            slug_hints=list(r.get("slug_hints") or []),
            location=r.get("location"),
        )
        for r in rows
    ]


def _company(c: Candidate, ats: str, slug: str, linked: bool, extra: list[str]) -> Company:
    return Company(
        id=domain_of(c.website),
        name=c.name,
        website=c.website,
        ats=ats,  # type: ignore[arg-type]
        ats_slug=slug,
        ats_linked=linked,
        team_size=c.team_size,
        stage=c.stage,
        location=c.location,
        sources=c.sources + extra,
    )


def _plain(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower())


def slug_looks_related(c: Candidate, slug: str) -> bool:
    """A site can link to someone else's board (a customer, a partner, a demo). Accept a
    linked board only if its name overlaps the company name or domain."""
    s, name, dom = _plain(slug), _plain(c.name), _plain(domain_of(c.website).split(".")[0])
    if not s:
        return False
    return any(a in b or b in a or a[:4] == b[:4] for a in (s,) for b in (name, dom) if b)


def guess(client: PoliteClient, c: Candidate) -> tuple[str, str, bool] | None:
    """Try slug guesses. Returns (ats, slug, confirmed) for the first board found."""
    domain = domain_of(c.website)
    hints = [*c.slug_hints, _plain(c.name), domain.split(".")[0]]
    for slug in dict.fromkeys(h for h in hints if h):
        for ats, url in GUESS_URLS.items():
            resp = client.get(url.format(s=slug), cache=False)
            if resp.status != 200:
                continue
            body = resp.text
            if ats == "greenhouse":
                # A matching board name is not proof: the "slice" board is a US pizza
                # company, not slice (India). Only a domain mention in the jobs counts.
                jobs = client.get(url.format(s=slug) + "/jobs?content=true", cache=False)
                body = jobs.text if jobs.status == 200 else ""
            elif ats == "lever" and body.strip() == "[]":
                continue
            return ats, slug, domain.lower() in body.lower()
    return None


def check(client: PoliteClient, c: Candidate, use_guess: bool, report: SeedReport) -> None:
    try:
        board = find_board(client, c.website)
    except Exception:
        board = None
    if board and board[0] in SUPPORTED:
        if slug_looks_related(c, board[1]):
            report.linked.append(_company(c, board[0], board[1], True, []))
        else:
            report.review.append(
                {
                    "name": c.name,
                    "website": c.website,
                    "ats": board[0],
                    "ats_slug": board[1],
                    "why": "website links to a board whose name looks unrelated (customer/demo?)",
                }
            )
        return
    if use_guess:
        hit = guess(client, c)
        if hit and hit[2]:
            report.guessed.append(_company(c, hit[0], hit[1], False, ["guessed"]))
            return
        if hit:
            report.review.append(
                {
                    "name": c.name,
                    "website": c.website,
                    "ats": hit[0],
                    "ats_slug": hit[1],
                    "why": "board found by guessing; its jobs never mention the company's domain",
                }
            )
            return
    report.missing.append(f"{c.name} ({c.website})")


def run(
    client: PoliteClient,
    candidates: list[Candidate],
    companies_path: Path,
    review_path: Path,
    use_guess: bool,
    workers: int = 16,
) -> SeedReport:
    report = SeedReport()
    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(lambda c: check(client, c, use_guess, report), candidates))
    existing = load_companies(companies_path)
    known = {(c.ats, (c.ats_slug or "").lower()) for c in existing}
    known_ids = {c.id for c in existing}
    added = [
        c
        for c in report.linked + report.guessed
        if (c.ats, (c.ats_slug or "").lower()) not in known and c.id not in known_ids
    ]
    save_companies(existing + _unique(added), companies_path)
    if report.review:
        review_path.write_text(
            "# Boards found by guessing that need a human check before use.\n"
            + yaml.safe_dump(report.review, sort_keys=False, allow_unicode=True),
            encoding="utf-8",
        )
    return report


def _unique(companies: list[Company]) -> list[Company]:
    seen: dict[str, Company] = {}
    for c in companies:
        seen.setdefault(c.id, c)
    return list(seen.values())
