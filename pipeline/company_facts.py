"""Short, sourced facts that help decide whether to apply: what the company does, funding,
investors, team size and where it hires.

Only from data we hold: the startups list (investor portfolios, filings, funding news), the
company's own job posts, and its open jobs. Every fact carries where it came from. A fact
nobody gives is left out, and the site shows "not known".
"""

from __future__ import annotations

import json
import re
from collections import Counter
from datetime import datetime
from pathlib import Path

from pipeline.company_type import LEGAL_ENDING, NOT_A_KIND
from pipeline.models import Company, Job
from pipeline.region import INDIA, in_india

OWN_POSTS = "its own job posts"
# Investors whose own list is the source: being on it is the fact.
NOT_INVESTORS = {"JobScoop discovery", "Product Hunt", "SEC EDGAR"}
SENTENCE = re.compile(r"[^.!?\n]*(?:\.\d[^.!?\n]*)*[.!?\n]?")
RAISED = re.compile(
    r"\braised\b|\b(?:pre-)?seed (?:round|funding)|series [a-f]\b|"
    r"\b(?:backed|funded) by\b|investors include|\bin funding\b",
    re.I,
)
MONEY = re.compile(
    r"[$₹€£]\s?\d[\d,.]*\s?(?:k|m|mn|b|bn|million|billion|cr|crores?|lakhs?)?\b", re.I
)
NOT_FUNDING = re.compile(
    r"\b(salary|stipend|ctc|compensation|per (year|month|annum)|bonus|lpa)\b", re.I
)
TEAM = re.compile(
    r"\b(?:team of|we(?:'re|’re| are)(?: now)?|with)"
    r"\s+(?:over |around |about |more than |nearly )?(\d{1,3}(?:,\d{3})+|\d{1,5})\+?"
    r"\s*(?:employees|people|members|team members|engineers and|staff|folks|person team)?\b",
    re.I,
)
TEAM_WORD = re.compile(r"\b(employees|people|team|members|staff|folks)\b", re.I)


def load_startups(folder: Path) -> dict[str, dict]:
    """Startups by the company id we check them under (else by website)."""
    out: dict[str, dict] = {}
    for name in ("startups_older.json", "startups.json"):
        path = folder / name
        if path.exists():
            for s in json.loads(path.read_text(encoding="utf-8")).get("startups", []):
                if not s["id"].startswith("name:"):
                    out[s.get("company_id") or s["id"]] = s
    return out


def _sentences(texts: list[str]):
    for text in texts:
        for m in SENTENCE.finditer(text):
            line = " ".join(m.group(0).strip("-•● \n").split())
            if 25 <= len(line) <= 260:
                yield line


def _most_said(lines: list[str]) -> str | None:
    """The sentence most posts share: a company's own boilerplate, not one post's aside."""
    if not lines:
        return None
    counts = Counter(lines)
    return max(counts, key=lambda x: (counts[x], -lines.index(x)))


def _about(company: Company, startup: dict, texts: list[str]) -> dict | None:
    said = startup.get("one_liner")
    if said:
        source = next((s for s in startup.get("sources", []) if s["kind"] == "portfolio"), None)
        source = source or next(iter(startup.get("sources", [])), {})
        return _fact(said, source.get("publisher", ""), source.get("url"))
    name = LEGAL_ENDING.sub("", company.name).strip(" ,.")
    if len(name) < 2:
        return None
    says = re.compile(
        rf"^{re.escape(name)}\b(?!['’])[^.]{{0,40}}?\b(?:is|builds|helps|makes|"
        rf"provides|enables|offers|powers)\b",
        re.I,
    )
    lines = [
        x
        for x in _sentences(texts)
        if says.match(x)
        and not NOT_A_KIND.match(re.split(r"\bis\s+", x, maxsplit=1)[-1])
        and not re.search(
            r"\b(equal|opportunity|hiring|looking for|seeking|recruit|committed to)\b", x, re.I
        )
    ]
    if not lines:  # "About Acme" or "Who we are", then the company in its own words
        head = re.compile(
            rf"^\W*(?:about (?:us|the company|{re.escape(name)})|who we are|company overview)\W*\n+"
            r"(?:\s*\n)*([^\n]{40,})",
            re.I | re.M,
        )
        found = [m.group(1) for t in texts if (m := head.search(t))]
        lines = [x for t in found for x in list(_sentences([t]))[:1]]
    best = _most_said(lines)
    return _fact(best, OWN_POSTS) if best else None


def _fact(text: str, source: str, url: str | None = None) -> dict:
    out = {"text": text if len(text) <= 220 else text[:217].rsplit(" ", 1)[0] + "…"}
    if source:
        out["from"] = source
    if url:
        out["url"] = url
    return out


def _funding(startup: dict, texts: list[str]) -> dict | None:
    for r in startup.get("rounds", []):
        source = next(iter(r.get("sources", [])), {})
        parts = [r["round"].replace("_", " ") if r["round"] != "round" else "round"]
        if r.get("amount_text"):
            parts.append(f"of {r['amount_text']}")
        if r.get("announced_at"):
            parts.append(f"in {_month(r['announced_at'])}")
        fact = _fact(
            " ".join([parts[0].capitalize(), *parts[1:]]),
            source.get("publisher", ""),
            source.get("url"),
        )
        if r.get("verification") == "unconfirmed":
            fact["unsure"] = True
        return fact
    lines = [
        x
        for x in _sentences(texts)
        if RAISED.search(x)
        and not NOT_FUNDING.search(x)
        and (
            MONEY.search(x)
            or re.search(r"\bbacked by [A-Z]|\bfunded by [A-Z]|investors include", x)
        )
    ]
    best = _most_said(lines)
    return _fact(best, OWN_POSTS) if best else None


def _month(iso: str) -> str:
    return datetime.fromisoformat(iso).strftime("%b %Y")


def _investors(company: Company, startup: dict) -> list[str]:
    names = [i for r in startup.get("rounds", []) for i in r.get("investors", [])]
    names += [
        s["publisher"].split(",")[0]
        for s in startup.get("sources", [])
        if s["kind"] == "portfolio" and s["publisher"] not in NOT_INVESTORS
    ]
    if any(s.startswith("yc:") for s in company.sources):
        names.append("Y Combinator")
    return list(dict.fromkeys(names))[:6]


def _team(company: Company, startup: dict, texts: list[str]) -> dict | None:
    size = startup.get("team_size")
    if size:
        source = next((s for s in startup.get("sources", []) if s["kind"] == "portfolio"), {})
        return _fact(f"{size} people", source.get("publisher", ""), source.get("url"))
    if company.team_size:
        return _fact(f"{company.team_size} people", "Y Combinator")
    lines = [x for x in _sentences(texts) if (m := TEAM.search(x)) and TEAM_WORD.search(m.group(0))]
    best = _most_said(lines)
    if not best:
        return None
    number = int(TEAM.search(best).group(1).replace(",", ""))
    # "a team of 6 engineers" is the job's team, not the company
    return _fact(f"About {number:,} people", OWN_POSTS) if number >= 20 else None


def _place(location: str) -> str | None:
    if re.search(r"\bremote\b", location, re.I):
        return "Remote"
    city = INDIA.search(location)
    if city and city.group(0).lower() not in ("india", "ind"):
        name = city.group(0).title()
        return {"Bangalore": "Bengaluru", "Gurgaon": "Gurugram"}.get(name, name)
    return location.split(",")[0].strip()[:40] or None


def _hires(open_jobs: list[Job]) -> dict:
    places = Counter()
    for j in open_jobs:
        places.update({p for loc in j.locations if (p := _place(loc))})
    return {
        "open": len(open_jobs),
        "india": sum(in_india(j) for j in open_jobs),
        "places": [[p, n] for p, n in places.most_common(4)],
    }


def facts(company: Company, startup: dict | None, texts: list[str], open_jobs: list[Job]) -> dict:
    """`texts`: the company's job posts (plain text). Unknown facts are missing keys."""
    startup = startup or {}
    out = {
        "about": _about(company, startup, texts),
        "funding": _funding(startup, texts),
        "investors": _investors(company, startup),
        "team": _team(company, startup, texts),
        "hires": _hires(open_jobs),
    }
    return {k: v for k, v in out.items() if v}
