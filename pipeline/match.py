"""Match feed jobs against a profile (PRD 6.6), for local mode: `python -m pipeline match`.

The web app does the same in the browser (web/src/lib/match.ts) and adds learning from
save/hide. Both read `data/match_rules.json`; the shared cases in
`pipeline/tests/fixtures/match_cases.json` keep the two in step.

Input rows are `data/jobs.json` entries (dicts) and its `companies` map.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from pipeline.profile import Profile, parse_pay
from pipeline.rules import Rules, has_phrase, load_rules, norm

SENIOR_LEVELS = {"senior", "staff", "director"}
SENIOR_NUMERAL = re.compile(
    r"\b(iii|iv|v|vi)\s*$|\b(iii|iv)\b|\bsnr\b|\bl[4-7]\b|\b(engineer|developer|sdet|sde|sre)\s*-?\s*[3-6]\b",
    re.I,
)
MID_NUMERAL = re.compile(r"\bii\b|\b(engineer|developer|sdet|sde|sre)\s*-?\s*2\b|\b2\s*$", re.I)
TITLE_END = re.compile(r",|\s[-–—|]\s|\(")
MID_LEVEL = "level II, usually 2+ years"
SEASONED = "the post asks for an experienced person"
MANAGER = re.compile(r"\b(manager|mgr|head|lead)\b", re.I)
MANAGES = "a manager or lead title, which often needs experience"
US_PLACE = re.compile(r"\b(usa|united states|us)\b|,\s*[a-z]{2}\s*,\s*usa", re.I)
INDIA = re.compile(
    r"\b(india|bengaluru|bangalore|hyderabad|mumbai|pune|gurugram|gurgaon|delhi|noida|"
    r"chennai|kolkata|ahmedabad|jaipur|kochi|coimbatore|indore|chandigarh)\b",
    re.I,
)
CITY_ALIASES = {"bengaluru": "bangalore", "bangalore": "bengaluru", "gurugram": "gurgaon"}
CITY_ALIASES |= {"gurgaon": "gurugram", "mumbai": "bombay"}
PUSH_FAMOUS = re.compile(r"big|famous|faang|maang|hyped|viral|well[- ]known|large", re.I)
GENERIC = {"engineer", "engineering", "developer", "role", "roles", "senior", "junior", "the"}


@dataclass
class Match:
    ok: bool
    score: int
    why_not: str | None = None
    reasons: list[str] = field(default_factory=list)
    gaps: list[str] = field(default_factory=list)


# ---------- roles ----------


def role_keys(phrase: str, rules: Rules) -> list[str]:
    """Role keys a profile phrase means ("Applied AI Engineer" -> ["ai"])."""
    text = norm(phrase)
    for role in rules.roles:
        if any(has_phrase(text, t) for t in role.triggers):
            return [role.key, *role.also]
    return []


def title_keys(title: str, rules: Rules) -> list[str]:
    """Role keys a job title is. "Product Manager, AI" is only product_manager: a title
    whose first match is an exclusive role is that role alone. After the role itself, a
    team name does not count: "Data Engineer, Marketing" is a data engineer."""
    t = norm(title)
    hits = [r for r in rules.roles if r.title.search(t)]
    if hits and hits[0].team:
        head = norm(TITLE_END.split(title)[0])
        if any(r.title.search(head) and not r.exclusive for r in rules.roles):
            hits = [r for r in hits if not r.team or r.title.search(head)]
    if hits and hits[0].exclusive:
        return [hits[0].key]
    return [r.key for r in hits if not r.exclusive]


def title_matches(title: str, phrase: str, rules: Rules) -> bool:
    keys = role_keys(phrase, rules)
    if keys:
        return bool(set(keys) & set(title_keys(title, rules)))
    core = [w for w in norm(phrase).split() if w not in GENERIC]
    return bool(core) and all(has_phrase(title, w) for w in core)


def role_fit(title: str, p: Profile, rules: Rules) -> tuple[str | None, str | None]:
    """("primary"|"also_fine"|"fresher_only"|None, the phrase that matched)."""
    for tier, phrases in (
        ("primary", p.roles.primary),
        ("also_fine", p.roles.also_fine),
        ("fresher_only", p.roles.only_if_fresher_friendly),
    ):
        for phrase in phrases:
            if title_matches(title, phrase, rules):
                return tier, phrase
    return None, None


# ---------- small facts ----------


def fresher_friendly(job: dict) -> bool:
    if job.get("exp_min") == 0 or job.get("type") in ("new_grad", "internship"):
        return True
    if job.get("level") == "intern":
        return True
    # "Associate" in a title says little when the post itself asks for years, or it is a manager.
    entry = job.get("level") == "entry" and job.get("exp_min") is None
    return entry and not MANAGER.search(job.get("title", ""))


def in_india(job: dict) -> bool:
    return job.get("remote_scope") == "india" or any(
        INDIA.search(loc) for loc in job.get("locations", [])
    )


def place_matches(location: str, place: str) -> bool:
    if has_phrase(location, place):
        return True
    alias = CITY_ALIASES.get(norm(place))
    return bool(alias and has_phrase(location, alias))


def salary_inr(job: dict, rules: Rules) -> float | None:
    """Top of the stated range, yearly, in INR. None when not stated or unreadable."""
    s = job.get("salary") or {}
    top = s.get("max") or s.get("min")
    if not top:
        pay = parse_pay(s.get("text")) if s.get("text") else None
        return pay.inr_year if pay else None
    rate = rules.fx_to_inr.get(str(s.get("currency") or "INR").upper())
    if rate is None:
        return None
    interval = str(s.get("interval") or "year").lower()
    per = 12 if "month" in interval else 2080 if "hour" in interval else 1
    return float(top) * rate * per


def lakh(inr: float) -> str:
    return f"{inr / 1e5:g} LPA"


def dealbreaker_hit(title: str, keywords: list[str], rules: Rules) -> str | None:
    t = norm(title)
    for kw in keywords:
        expansions = [pat for trig, pat in rules.dealbreakers if any(x in norm(kw) for x in trig)]
        if any(pat.search(t) for pat in expansions):
            return kw
        if not expansions and len(kw.split()) <= 4 and has_phrase(t, kw):
            return kw
    return None


def wants_service_out(p: Profile, rules: Rules) -> bool:
    types = {norm(t).replace(" ", "_") for t in p.dealbreakers.company_type}
    return p.company_preferences.product_only or bool(types & rules.service_types)


# ---------- hard filters ----------


def hard_filter(job: dict, company: dict, p: Profile, rules: Rules) -> tuple[str | None, list[str]]:
    """(reason it is filtered out or None, soft gaps found on the way)."""
    gaps: list[str] = []
    title = job.get("title", "")
    wanted = set(p.types_wanted)
    if wanted and job.get("type") not in wanted | {"unknown"}:
        return f"not a type you want ({job.get('type')})", gaps
    hit = dealbreaker_hit(title, p.dealbreakers.role_keywords, rules)
    if hit:
        return f"role you skip ({hit})", gaps
    if company.get("type") == "service" and wants_service_out(p, rules):
        return "service company", gaps
    exp = job.get("exp_min")
    if p.is_fresher:
        if job.get("level") in SENIOR_LEVELS:
            return f"{job.get('level')} level", gaps
        if SENIOR_NUMERAL.search(title):
            return "senior level (III or above)", gaps
        if MID_NUMERAL.search(title):
            gaps.append(MID_LEVEL)
        if exp is not None and exp >= 3:
            return f"asks {exp}+ years", gaps
        if job.get("seasoned") and exp is None:
            gaps.append(SEASONED)
        manages = MANAGER.search(title) and exp is None and not fresher_friendly(job)
        if manages and not MANAGER.search(role_fit(title, p, rules)[1] or ""):
            gaps.append(MANAGES)
    if job.get("mba") and p.degree and "mba" not in p.degree.lower():
        return "asks for an MBA", gaps
    tier, _ = role_fit(title, p, rules)
    if tier is None and (p.roles.primary or p.roles.also_fine):
        return "not one of your roles", gaps
    if tier is None or tier == "fresher_only":
        exp_roles = p.dealbreakers.experience_required_for
        if any(title_matches(title, r, rules) for r in exp_roles):
            if exp is not None and exp >= 1:
                return f"asks {exp}+ years for a role you take only as a fresher", gaps
            if exp is None and not fresher_friendly(job):
                gaps.append("check the years it asks for")
    if tier == "fresher_only" and not fresher_friendly(job):
        return "only if fresher-friendly, and this one doesn't say so", gaps
    why = location_block(job, company, p, rules, gaps)
    if why:
        return why, gaps
    pay = salary_inr(job, rules)
    floor = p.floor
    if pay is not None and floor and pay < floor.inr_year:
        return f"pay under your floor ({lakh(pay)})", gaps
    return None, gaps


def remote_scope(job: dict, company: dict) -> str:
    """The job's remote scope; when unstated, a guess from where the company is based:
    "india_based" or "us_based" (still not a fact, so it is shown as a gap)."""
    scope = job.get("remote_scope", "unknown")
    if scope != "unknown":
        return scope
    region = load_rules().remote_regions.search(
        " ".join([job.get("title", ""), *job.get("locations", [])])
    )
    if region:
        return f"region:{region.group(1).lower()}"
    where = company.get("location") or ""
    if INDIA.search(where):
        return "india_based"
    if US_PLACE.search(where):
        return "us_based"
    return "unknown"


def location_block(
    job: dict, company: dict, p: Profile, rules: Rules, gaps: list[str]
) -> str | None:
    if job.get("remote") == "remote":
        scope = remote_scope(job, company)
        if scope == "india_based":
            gaps.append("remote; company is in India, so India likely works")
            return None
        if scope.startswith("region:"):
            return f"remote, {scope.split(':', 1)[1]} only"
        if scope == "us_based":
            gaps.append("remote, from where not stated; company is US-based")
            return None
        if scope in p.remote.reject:
            return f"remote, {scope.replace('_', ' ')}"
        if p.remote.accept and scope not in p.remote.accept:
            if scope != "unknown":
                return f"remote, {scope.replace('_', ' ')}"
            gaps.append("remote, but from where is not stated")
        return None
    places = [x for x in p.locations.preferred if norm(x) != "remote"]
    locs = job.get("locations", [])
    if not places:
        only_remote = p.locations.preferred and not p.locations.open_to_relocate
        return "an office job, and you want remote" if only_remote else None
    if not locs:
        gaps.append("location not stated")
        return None
    if any(place_matches(loc, place) for loc in locs for place in places):
        return None
    reloc = p.locations.open_to_relocate
    may_move = reloc is True or (isinstance(reloc, list) and any(_can_move(job, r) for r in reloc))
    if not may_move:
        return f"not in your locations ({locs[0]})"
    need = p.relocate_pay
    pay = salary_inr(job, rules)
    if need and pay is not None and pay < need.inr_year:
        return f"outside your cities and pays under {lakh(need.inr_year)}"
    if need and pay is None:
        gaps.append(f"outside your cities; you'd move for {lakh(need.inr_year)}+, pay not stated")
    return None


def _can_move(job: dict, where: str) -> bool:
    if norm(where) == "india":
        return in_india(job)
    return any(place_matches(loc, where) for loc in job.get("locations", []))


# ---------- score ----------


def match(job: dict, company: dict, p: Profile, now: datetime, rules: Rules | None = None) -> Match:
    rules = rules or load_rules()
    why_not, gaps = hard_filter(job, company, p, rules)
    reasons: list[str] = []
    score = 0
    tier, phrase = role_fit(job.get("title", ""), p, rules)
    score += {"primary": 35, "also_fine": 22, "fresher_only": 18}.get(tier or "", 0)
    if phrase:
        reasons.append(f"{phrase} role")
    else:
        gaps.append("role outside your list")
    s, r, g = skill_part(job, p, rules)
    score, reasons, gaps = score + s, reasons + r, gaps + g
    score += stack_part(job, p, rules, gaps)
    score += level_part(job, p, reasons, gaps)
    score += place_part(job, company, p, reasons)
    score += domain_part(job, company, p, rules, reasons)
    score += fresh_part(job, now, reasons)
    score += company_part(job, company, p, reasons)
    pay = salary_inr(job, rules)
    if pay is not None and p.great and pay >= p.great.inr_year:
        score += 5
        reasons.append(f"pays {lakh(p.great.inr_year)}+")
    score = max(0, min(100, score))
    return Match(ok=why_not is None, score=score, why_not=why_not, reasons=reasons, gaps=gaps)


def canon_skill(name: str, rules: Rules) -> str:
    low = norm(name).replace(" basics", "").strip()
    if low in rules.skill_aliases:
        return rules.skill_aliases[low]
    for canon in rules.skills:
        if norm(canon) == low:
            return canon
    return name.strip()


def skill_part(job: dict, p: Profile, rules: Rules) -> tuple[int, list[str], list[str]]:
    mine = {canon_skill(s, rules) for s in p.skills}
    # A skill the rules don't know counts when the title itself names it.
    title = job.get("title", "")
    named = [s for s in sorted(mine) if s not in rules.skills and has_phrase(title, s)]
    theirs = list(dict.fromkeys([*job.get("skills", []), *named]))
    if not theirs:
        return 10, [], []
    hit = [s for s in theirs if s in mine]
    missing = [s for s in theirs if s not in mine]
    reasons = [f"matches {', '.join(hit[:3])}"] if hit else []
    gaps = [f"gap: {', '.join(missing[:3])}"] if missing else []
    return round(25 * min(1.0, len(hit) / 3)), reasons, gaps


def stack_part(job: dict, p: Profile, rules: Rules, gaps: list[str]) -> int:
    """A title built around tools you don't list ("PHP Developer", "Kubernetes Engineer") is
    a poor fit however common the role: -15, unless it names one of yours too."""
    if not p.skills:
        return 0
    mine = {canon_skill(s, rules) for s in p.skills}
    named = [name for name, pat in rules.skills.items() if pat.search(job.get("title", ""))]
    named = [n for n in named if n not in rules.broad_skills]
    if not named or mine & set(named):
        return 0
    gaps.append(f"built around {', '.join(named[:2])}")
    return -15


def level_part(job: dict, p: Profile, reasons: list[str], gaps: list[str]) -> int:
    exp = job.get("exp_min")
    if not p.is_fresher:
        return 7
    if fresher_friendly(job):
        said = job.get("level") != "entry" or exp == 0 or job.get("type") == "new_grad"
        reasons.append("fresher friendly" if said else "junior title")
        return 10 if said else 8
    if exp is None:
        return -8 if {MID_LEVEL, SEASONED, MANAGES} & set(gaps) else 5
    gaps.append(f"asks {exp}+ years")
    return 7 if exp == 1 else 2


def place_part(job: dict, company: dict, p: Profile, reasons: list[str]) -> int:
    if job.get("remote") == "remote":
        scope = remote_scope(job, company)
        if scope in p.remote.prefer:
            reasons.append("remote, worldwide" if scope == "global" else f"remote, {scope}")
            return 10 - p.remote.prefer.index(scope)
        return {"india_based": 7, "unknown": 4, "us_based": 2}.get(scope, 5)
    places = [x for x in p.locations.preferred if norm(x) != "remote"]
    for loc in job.get("locations", []):
        for place in places:
            if place_matches(loc, place):
                reasons.append(f"in {place}")
                return 8
    return 4


def domain_part(job: dict, company: dict, p: Profile, rules: Rules, reasons: list[str]) -> int:
    wanted = wanted_domains(p, rules)
    have = set(job.get("domains", [])) | set(company.get("domains", []))
    hit = [k for k in wanted if k in have]
    if not hit:
        return 0
    reasons.append(rules.domains[hit[0]][0])
    return 10


def wanted_domains(p: Profile, rules: Rules) -> list[str]:
    out: list[str] = []
    for phrase in p.company_preferences.best_fit_domains:
        for key, (_label, triggers, _pat) in rules.domains.items():
            if any(has_phrase(phrase, t) for t in triggers) and key not in out:
                out.append(key)
    return out


def fresh_part(job: dict, now: datetime, reasons: list[str]) -> int:
    when = job.get("posted_at") or (None if job.get("baseline") else job.get("first_seen_at"))
    if not when:
        return 0
    hours = (now - datetime.fromisoformat(when)).total_seconds() / 3600
    if hours < 6:
        reasons.append(f"posted {max(1, int(hours))}h ago")
        return 5
    return 4 if hours < 24 else 2 if hours < 48 else 0


STAGE_GROUPS = {"early": {"pre_seed", "seed", "series_a"}, "growth": {"series_b", "series_c"}}


def stage_ok(stage: str | None, wanted: list[str]) -> bool:
    if not stage or not wanted:
        return False
    want = {norm(w).replace(" ", "_") for w in wanted}
    s = norm(stage).replace(" ", "_")
    return s in want or bool(STAGE_GROUPS.get(s, set()) & want)


def company_part(job: dict, company: dict, p: Profile, reasons: list[str]) -> int:
    prefs = p.company_preferences
    points = 0
    if stage_ok(company.get("stage"), prefs.stage_preference):
        points += 3
        reasons.append(f"{company['stage'].lower()} stage")
    if company.get("type") == "product":
        points += 1
    if job.get("verified"):
        points += 1
    if company.get("famous") and any(PUSH_FAMOUS.search(x) for x in prefs.push_down):
        points -= 8
    watch = {norm(str(w.get("name", ""))) for w in p.watchlist}
    if norm(company.get("name", "")) in watch:
        points += 5
        reasons.append("on your watchlist")
    return points


def add_startup_facts(companies: dict[str, dict], startups: list[dict]) -> None:
    """Fill in a company's missing stage, team size and home from the startups list
    (data/startups.json). What the feed says is never replaced."""
    for s in startups:
        company = companies.get(s.get("company_id") or s["id"])
        if company:
            for key in ("stage", "team_size", "location"):
                if s.get(key) and not company.get(key):
                    company[key] = s[key]


def rank(feed: dict[str, Any], p: Profile, now: datetime) -> list[tuple[dict, Match]]:
    rules = load_rules()
    companies = feed.get("companies", {})
    out = [(j, match(j, companies.get(j["company_id"], {}), p, now, rules)) for j in feed["jobs"]]
    out.sort(key=lambda jm: (not jm[1].ok, -jm[1].score))
    return out
