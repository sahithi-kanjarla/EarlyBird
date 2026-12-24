"""`python -m pipeline opportunities`: curated programs + live dates -> data/opportunities.json."""

from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from functools import partial
from pathlib import Path

import yaml

from pipeline.http import PoliteClient, RobotsBlocked
from pipeline.opportunities import deadlines, feeds, readers
from pipeline.opportunities.model import Opportunity

CLOSING_DAYS = 14


@dataclass
class Report:
    checked: list[str] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)


@dataclass
class Curated:
    programs: list[Opportunity]
    checks: dict[str, str]  # program id -> reader name
    urls: dict[str, str]  # program id -> the official page to read, when not its `url`
    repos: dict[str, list[str]]  # language -> repos for good first issues


def load_list(path: Path) -> Curated:
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    rows = data.get("programs", [])
    return Curated(
        programs=[
            Opportunity(**{k: v for k, v in r.items() if k not in ("check", "check_url")})
            for r in rows
        ],
        checks={r["id"]: r["check"] for r in rows if r.get("check")},
        urls={r["id"]: r["check_url"] for r in rows if r.get("check_url")},
        repos=data.get("good_first_issue_repos", {}),
    )


def _get(client: PoliteClient, url: str, report: Report, who: str, **kw) -> str | None:
    try:
        r = client.get(url, **kw)
    except Exception as e:  # noqa: BLE001 - one bad site must not stop the run
        report.problems.append(f"{who}: {type(e).__name__}")
        return None
    if r.status != 200:
        report.problems.append(f"{who}: HTTP {r.status}")
        return None
    report.checked.append(who)
    return r.text


def collect(
    client: PoliteClient, path: Path, now: datetime, github_token: str = ""
) -> tuple[list[Opportunity], Report]:
    curated = load_list(path)
    report = Report()
    out: list[Opportunity] = []
    for p in curated.programs:
        kind = curated.checks.get(p.id)
        if kind == "gsoc":
            text = _get(client, readers.GSOC_API, report, "GSoC")
            out.append(readers.gsoc(p, text, now) if text else p)
        elif kind == "outreachy":
            text = _get(client, readers.OUTREACHY, report, "Outreachy")
            out.append(readers.outreachy(p, text, now) if text else p)
        elif kind == "mlh":
            url = readers.MLH_EVENTS.format(season=readers.mlh_season(now))
            text = _get(client, url, report, "MLH")
            out.append(p.model_copy(update={"url": url}))
            out += readers.mlh(p, text, now) if text else []
    rest = [p for p in curated.programs if curated.checks.get(p.id) in (None, "page", "link")]
    with ThreadPoolExecutor(6) as pool:
        for got in pool.map(lambda p: check_page(client, p, curated, report, now), rest):
            out += [got] if got else []
    out += open_lists(client, report, now)
    headers = {"Authorization": f"Bearer {github_token}"} if github_token else None
    for skill, repos in curated.repos.items():
        params = {"q": readers.github_query(repos), "sort": "created", "per_page": "10"}
        text = _get(client, readers.GITHUB_SEARCH, report, f"GitHub {skill}",
                    params=params, headers=headers)  # fmt: skip
        out += readers.github_issues(text, skill, now) if text else []
    unique: dict[str, Opportunity] = {}
    for o in out:
        unique.setdefault(o.id, o)
    return list(unique.values()), report


BLOCKS = "The site does not allow automatic checks."
NO_ANSWER = "The official page did not open when we checked."
NO_DATE = "The official page does not say if it is open."


def check_page(
    client: PoliteClient, p: Opportunity, curated: Curated, report: Report, now: datetime
) -> Opportunity | None:
    """Open a program's page and work out its status from what the page says. A page that is
    gone drops the program. Anything we cannot confirm says why, and is never called open.
    Lists tagged `browse` and programs with `check: link` are for the reader's own browser."""
    if "browse" in p.tags or curated.checks.get(p.id) == "link":
        return p.model_copy(update={"unconfirmed": BLOCKS})
    page = curated.urls.get(p.id, p.url)
    try:
        r = client.get(page, quick=True, cache=False)
    except RobotsBlocked:
        return p.model_copy(update={"unconfirmed": BLOCKS})
    except Exception as e:  # noqa: BLE001
        report.problems.append(f"{p.name}: {type(e).__name__}")
        return p.model_copy(update={"unconfirmed": NO_ANSWER})
    if r.status in (404, 410):
        report.problems.append(f"{p.name}: page gone (HTTP {r.status}), left out")
        return None
    if r.status != 200:
        report.problems.append(f"{p.name}: HTTP {r.status}")
        return p.model_copy(update={"unconfirmed": NO_ANSWER})
    report.checked.append(p.name)
    update: dict = {"checked_at": now, "source": page}
    if p.always:
        return p.model_copy(update=update | {"status": "open"})
    said = deadlines.read_page(r.text, now)
    update |= {"status": said.state, "deadline_text": said.quote}
    if said.deadline:
        update |= {"deadline": said.deadline, "deadline_label": "Apply by"}
    if said.state == "unknown":
        update["unconfirmed"] = NO_DATE
    return p.model_copy(update=update)


KEEP_CHECK = timedelta(days=7)
# Ids of the items each dated list gives, to bring back when that list fails for a run.
LIST_IDS = {
    "ML Contests": "ml:",
    "Codeforces": "cf:",
    "FOSS United": "foss:",
    "confs.tech": ("conf:", "cfp:"),
    "papers": "paper:",
    "MLH": "mlh:",
    "GitHub": "gh:",
}


def keep_last(
    items: list[Opportunity], old: list[Opportunity], report: Report, now: datetime
) -> list[Opportunity]:
    """A site that is down for one run must not wipe what it said yesterday: use the last
    confirmed answer for up to 7 days. The browser still closes it when its deadline passes."""
    known = {
        o.id: o
        for o in old
        if o.checked_at and now - o.checked_at < KEEP_CHECK and o.status != "unknown"
    }
    out = []
    for o in items:
        last = known.get(o.id)
        missed = o.checked_at is None and o.unconfirmed in ("", NO_ANSWER)
        out.append(last if last and missed else o)
    have = {o.id for o in out}
    failed = tuple(
        prefix
        for name, ids in LIST_IDS.items()
        if any(p.startswith(name) for p in report.problems)
        for prefix in ([ids] if isinstance(ids, str) else ids)
    )
    ended = [o.deadline or o.ends_at for o in known.values()]
    back = [
        o
        for o, end in zip(known.values(), ended, strict=True)
        if failed and o.id.startswith(failed) and o.id not in have and (not end or end > now)
    ]
    return out + back


def load(path: Path) -> list[Opportunity]:
    """The last run's items, or none."""
    if not path.exists():
        return []
    rows = json.loads(path.read_text(encoding="utf-8")).get("items", [])
    return [Opportunity.model_validate(r) for r in rows]


def open_lists(client: PoliteClient, report: Report, now: datetime) -> list[Opportunity]:
    """Every dated list in feeds.py. A list that fails is reported and skipped."""
    jobs = [
        ("ML Contests", feeds.ML_CONTESTS, feeds.ml_contests),
        ("Codeforces", feeds.CODEFORCES, feeds.codeforces),
        ("FOSS United", feeds.FOSS_UNITED, feeds.foss_united),
    ]
    for topic in feeds.CONF_TOPICS:
        for year in sorted({now.year, (now + timedelta(days=120)).year}):
            url = feeds.CONFS.format(year=year, topic=topic)
            jobs.append((f"confs.tech {topic} {year}", url, partial(_conferences, topic=topic)))
    for file, area in feeds.PAPER_FILES.items():
        url = feeds.PAPERS.format(file=file)
        jobs.append((f"papers {file}", url, partial(_papers, area=area)))
    out: list[Opportunity] = []
    for name, url, read in jobs:
        text = _get(client, url, report, name)
        if text is None:
            continue
        try:
            out += read(text, now=now)
        except (KeyError, ValueError, TypeError, AttributeError, yaml.YAMLError) as e:
            report.problems.append(f"{name}: changed shape ({type(e).__name__})")
    return out


def _conferences(text: str, now: datetime, topic: str) -> list[Opportunity]:
    return feeds.conferences(text, topic, now)


def _papers(text: str, now: datetime, area: str) -> list[Opportunity]:
    return feeds.papers(text, area, now)


def mark_new(items: list[Opportunity], seen_path: Path, now: datetime) -> None:
    """Remember when each item was first seen (data/state/opportunities_seen.json), so the
    site can put new ones first. On the first run nothing counts as new."""
    first_run = not seen_path.exists()
    seen: dict[str, str] = {} if first_run else json.loads(seen_path.read_text(encoding="utf-8"))
    stamp = now.isoformat(timespec="seconds")
    for o in items:
        when = seen.setdefault(o.id, "" if first_run else stamp)
        o.first_seen_at = datetime.fromisoformat(when) if when else None
    current = {o.id for o in items}
    cutoff = (now - timedelta(days=180)).isoformat()
    kept = {k: v for k, v in seen.items() if k in current or v > cutoff}
    seen_path.parent.mkdir(parents=True, exist_ok=True)
    seen_path.write_text(json.dumps(kept, indent=0, sort_keys=True), encoding="utf-8")


def closing_soon(o: Opportunity, now: datetime, days: int = CLOSING_DAYS) -> bool:
    return bool(o.deadline and now <= o.deadline <= now + timedelta(days=days))


def write(path: Path, items: list[Opportunity], report: Report, now: datetime) -> None:
    data = {
        "generated_at": now.isoformat(timespec="seconds"),
        "closing_days": CLOSING_DAYS,
        "count": len(items),
        "checked": report.checked,
        "problems": report.problems,
        "items": [o.model_dump(mode="json", exclude_none=True) for o in items],
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)
