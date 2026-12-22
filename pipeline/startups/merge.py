"""Mentions -> startups: one per company (by domain), rounds merged, verification levels.

Funding verification (PRD 6.4): `verified` = an official filing (SEC Form D), the
company's own announcement or an investor/accelerator portfolio page; `likely` = two or
more independent news publishers; `unconfirmed` = one source.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from datetime import datetime

from pipeline.company_type import is_famous
from pipeline.models import Company
from pipeline.startups.model import Mention, Round, Source, Startup

LEGAL = re.compile(
    r"\b(inc|llc|ltd|limited|pvt|private|corp|corporation|gmbh|technologies|technology|co)\b\.?",
    re.I,
)
INDIA = re.compile(
    r"\b(india|bengaluru|bangalore|hyderabad|mumbai|pune|gurugram|gurgaon|delhi|noida|"
    r"chennai|kolkata|ahmedabad|jaipur|kochi)\b",
    re.I,
)
US = re.compile(
    r"\b(usa|united states|san francisco|new york|nyc|california|boston|seattle|austin)\b", re.I
)
US_STATE = re.compile(r",\s*[A-Z]{2}\b")
EUROPE = re.compile(r"\b(london|uk|berlin|paris|germany|france|amsterdam|stockholm|europe)\b", re.I)
INR_TEXT = re.compile(r"₹|\brs\b|inr|\bcr\b", re.I)
INDIAN_PUBLISHERS = {"inc42", "entrackr", "yourstory", "antler india"}
INDIAN_PUBLISHERS |= {"indian startup news", "startuptalky"}
# Investors and incubators whose portfolio is (nearly) all Indian companies.
INDIAN_PUBLISHERS |= {"better capital", "india quotient", "nsrcel", "stellaris", "3one4 capital"}
VERIFYING = {"sec", "portfolio"}
# Kinds that only add to a startup another source found (a launch says nothing on its own).
# Discovery finds companies of every size, so a new board marks a startup, it doesn't make one.
ENRICH_ONLY = {"producthunt", "discovery"}
# Words left out when matching names across sources ("House Of Brands Kharesiya" and
# "Kharesiya Brands" are one company).
GENERIC = {"the", "of", "house", "brands", "brand", "labs", "lab", "ai", "app", "hq", "io"}
ROUND_ORDER = ["angel", "pre_seed", "seed", "pre_series_a", "series_a", "pre_series_b"]
ROUND_ORDER += ["series_b", "series_c", "series_d", "series_e"]


def name_key(name: str) -> str:
    """ "Foo Technologies Pvt. Ltd." and "Foo" -> "foo"."""
    base = LEGAL.sub(" ", name.lower().replace("’", "'"))
    return " ".join(re.sub(r"[^a-z0-9]+", " ", base).split())


def match_key(name: str) -> str:
    words = [w for w in name_key(name).split() if w not in GENERIC]
    return " ".join(sorted(words)) or name_key(name)


def slug(name: str) -> str:
    return name_key(name).replace(" ", "-") or "unknown"


def resolve_keys(mentions: list[Mention], companies: list[Company]) -> list[str]:
    """A company id per mention: its domain, else the domain another mention gives for the
    same name, else "name:<slug>". Our company list is not used here: a shared name there
    is too weak to claim a website (run.link flags such matches instead)."""
    del companies
    by_name: dict[str, str] = {}
    for m in mentions:
        if m.domain:
            by_name.setdefault(match_key(m.name), m.domain)
    for m in mentions:  # the first spelling seen names the group
        by_name.setdefault(match_key(m.name), f"name:{slug(m.name)}")
    return [m.domain or by_name[match_key(m.name)] for m in mentions]


def region_of(location: str, sources: list[Source], amount_texts: list[str]) -> str:
    if INDIA.search(location) or any(INR_TEXT.search(a) for a in amount_texts):
        return "india"
    if location and (US.search(location) or US_STATE.search(location)):
        return "us"
    if EUROPE.search(location):
        return "europe"
    pubs = {s.publisher.lower() for s in sources}
    if pubs & INDIAN_PUBLISHERS:
        return "india"
    if "sec edgar" in pubs:
        return "us"
    return "unknown"


def _month(d: datetime | None) -> str:
    return d.strftime("%Y-%m") if d else "unknown"


def rounds_of(key: str, mentions: list[Mention]) -> list[Round]:
    """Group funding mentions by round and month (PRD 6.3: company:round:YYYY-MM)."""
    groups: dict[str, list[Mention]] = defaultdict(list)
    for m in mentions:
        if m.source.kind in ("news", "sec") and (m.round or m.amount_usd):
            groups[f"{key}:{m.round or 'round'}:{_month(m.source.date)}"].append(m)
    out = []
    for rid, ms in groups.items():
        amounts = [m.amount_usd for m in ms if m.amount_usd]
        best = max(ms, key=lambda m: m.amount_usd or 0)
        sources = _unique_sources(ms)
        out.append(
            Round(
                id=rid,
                round=ms[0].round or "round",
                amount_usd=max(amounts) if amounts else None,
                amount_text=best.amount_text,
                investors=list(dict.fromkeys(i for m in ms for i in m.investors))[:8],
                announced_at=min((m.source.date for m in ms if m.source.date), default=None),
                sources=sources,
                verification=verification(sources),
            )
        )
    return join_vague(out)


def join_vague(rounds: list[Round]) -> list[Round]:
    """One raise is often reported once as "Series C" and once as just "raises Rs 500 Cr":
    a nameless round joins the named one of the same month. Newest first."""
    named = {r.id.rsplit(":", 1)[1]: r for r in rounds if r.round != "round"}
    out = []
    for r in rounds:
        same = named.get(r.id.rsplit(":", 1)[1]) if r.round == "round" else None
        if same is None:
            out.append(r)
            continue
        urls = {x.url for x in same.sources}
        same.sources = same.sources + [x for x in r.sources if x.url not in urls]
        same.verification = verification(same.sources)
        same.investors = list(dict.fromkeys(same.investors + r.investors))[:8]
        same.amount_usd = same.amount_usd or r.amount_usd
        same.amount_text = same.amount_text or r.amount_text
    return sorted(
        out, key=lambda r: r.announced_at.timestamp() if r.announced_at else 0, reverse=True
    )


def _unique_sources(ms: list[Mention]) -> list[Source]:
    seen, out = set(), []
    for m in ms:
        if m.source.url not in seen:
            seen.add(m.source.url)
            out.append(m.source)
    return out


def verification(sources: list[Source]) -> str:
    if any(s.kind in VERIFYING for s in sources):
        return "verified"
    publishers = {s.publisher.lower() for s in sources if s.kind == "news"}
    return "likely" if len(publishers) >= 2 else "unconfirmed"


def stage_of(rounds: list[Round], batch: str | None, company_stage: str | None) -> str | None:
    named = [r.round for r in rounds if r.round in ROUND_ORDER]
    if named:
        return max(named, key=ROUND_ORDER.index)
    if batch and not company_stage:
        return "pre_seed"
    return company_stage.lower() if company_stage else None


def build_one(key: str, ms: list[Mention], company: Company | None) -> Startup:
    names = Counter(m.name for m in ms)
    portfolio = [m for m in ms if m.source.kind == "portfolio"]
    name = (portfolio[0].name if portfolio else None) or (company.name if company else None)
    name = name or names.most_common(1)[0][0]
    rounds = rounds_of(key, ms)
    sources = _unique_sources(ms)
    location = next((m.location for m in portfolio + ms if m.location), "") or (
        company.location if company and company.location else ""
    )
    # A YC batch says more than another programme's cohort, so it is the one shown.
    batches = [m.batch for m in ms if m.batch]
    batch = next((b for b in batches if b.startswith("YC ")), batches[0] if batches else None)
    news_pubs = {s.publisher.lower() for s in sources if s.kind == "news"}
    levels = [r.verification for r in rounds] + (["verified"] if portfolio else [])
    level = next((v for v in ("verified", "likely") if v in levels), "unconfirmed")
    raised = sum(r.amount_usd for r in rounds if r.amount_usd) or None
    domain = None if key.startswith("name:") else key
    return Startup(
        id=key,
        name=name,
        website=f"https://{domain}" if domain else None,
        one_liner=next((m.one_liner for m in portfolio + ms if m.one_liner), ""),
        location=location,
        region=region_of(location, sources, [m.amount_text for m in ms]),
        stage=stage_of(
            rounds,
            batch,
            next((m.stage for m in ms if m.stage), None) or (company.stage if company else None),
        ),
        total_raised_usd=raised,
        rounds=rounds,
        team_size=next((m.team_size for m in ms if m.team_size), None)
        or (company.team_size if company else None),
        founders=list({f.name: f for m in portfolio for f in m.founders}.values())[:6],
        batch=batch,
        tags=list(dict.fromkeys(t for m in ms for t in m.tags))[:6],
        sources=sources,
        verification=level,
        coverage=len(news_pubs),
        famous=is_famous(Company(id=domain or "x.unknown", name=name)),
        last_activity_at=max((s.date for s in sources if s.date), default=None),
    )


def build(mentions: list[Mention], companies: list[Company]) -> list[Startup]:
    keys = resolve_keys(mentions, companies)
    groups: dict[str, list[Mention]] = defaultdict(list)
    for key, m in zip(keys, mentions, strict=True):
        groups[key].append(m)
    by_id = {c.id: c for c in companies}
    return [
        build_one(k, ms, by_id.get(k))
        for k, ms in groups.items()
        if any(m.source.kind not in ENRICH_ONLY for m in ms)
    ]
