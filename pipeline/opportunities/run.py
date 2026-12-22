"""`python -m pipeline opportunities`: curated programs + live dates -> data/opportunities.json."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path

import yaml

from pipeline.http import PoliteClient
from pipeline.opportunities import readers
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
    repos: dict[str, list[str]]  # language -> repos for good first issues


def load_list(path: Path) -> Curated:
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    rows = data.get("programs", [])
    return Curated(
        programs=[Opportunity(**{k: v for k, v in r.items() if k != "check"}) for r in rows],
        checks={r["id"]: r["check"] for r in rows if r.get("check")},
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
        else:
            out.append(p)
    headers = {"Authorization": f"Bearer {github_token}"} if github_token else None
    for language, repos in curated.repos.items():
        params = {"q": readers.github_query(repos), "sort": "created", "per_page": "10"}
        text = _get(client, readers.GITHUB_SEARCH, report, f"GitHub {language}",
                    params=params, headers=headers)  # fmt: skip
        out += readers.github_issues(text, language, now) if text else []
    return out, report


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
