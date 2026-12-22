"""Opportunity readers against pages recorded live on 2026-12-22, plus the full run
through the real fetch code on a mock network."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import httpx

from pipeline.config import DATA_DIR
from pipeline.http import PoliteClient
from pipeline.opportunities import readers
from pipeline.opportunities import run as orun
from pipeline.opportunities.model import Opportunity

FIX = Path(__file__).parent / "fixtures" / "opportunities"
NOW = datetime(2026, 12, 22, 6, tzinfo=UTC)


def read(name: str) -> str:
    return (FIX / name).read_text(encoding="utf-8")


def base(id_: str, kind="open_source") -> Opportunity:
    return Opportunity(id=id_, name=id_.upper(), url=f"https://{id_}.test/", kind=kind)


def test_gsoc_dates_from_official_json():
    o = readers.gsoc(base("gsoc"), read("gsoc_programs.json"), NOW)
    assert o.name == "GSOC 2027" and o.status == "upcoming"
    assert o.opens_at == datetime(2027, 3, 15, 18, tzinfo=UTC)
    assert o.deadline == datetime(2027, 3, 30, 18, tzinfo=UTC)
    assert [m.label for m in o.milestones][:2] == [
        "Accepted Orgs Announced",
        "Contributor Proposals Open",
    ]
    later = readers.gsoc(
        base("gsoc"), read("gsoc_programs.json"), datetime(2027, 3, 20, tzinfo=UTC)
    )
    assert later.status == "open"


def test_outreachy_status_and_round_table():
    o = readers.outreachy(base("outreachy"), read("outreachy_apply.html"), NOW)
    assert o.status == "closed"
    due = next(m for m in o.milestones if m.label == "Initial applications due")
    assert due.text == "end of February / early September" and due.at is None
    assert "as the site words them" in o.note


def test_mlh_events_upcoming_with_place_and_mode():
    events = readers.mlh(base("mlh", "hackathon"), read("mlh_events.html"), NOW)
    assert events and all(e.kind == "hackathon" and e.starts_at for e in events)
    assert all(e.starts_at >= NOW for e in events)
    india = [e for e in events if e.location.endswith(", IN")]
    assert india and "india_ok" in india[0].tags
    assert all("?" not in e.url for e in events)  # tracking parameters dropped
    assert (
        readers.mlh(
            base("mlh", "hackathon"), read("mlh_events.html"), datetime(2027, 6, 1, tzinfo=UTC)
        )
        == []
    )


def test_mlh_season_name():
    assert readers.mlh_season(NOW) == 2027
    assert readers.mlh_season(datetime(2027, 3, 1, tzinfo=UTC)) == 2027


def test_github_good_first_issues():
    q = readers.github_query(["fastapi/fastapi", "encode/httpx"])
    assert "repo:fastapi/fastapi repo:encode/httpx" in q and 'label:"good first issue"' in q
    issues = readers.github_issues(read("github_issues.json"), "python", NOW)
    assert len(issues) == 3 and issues[0].kind == "issue"
    assert issues[0].url.startswith("https://github.com/") and "/" in issues[0].org


def test_curated_list_has_no_invented_dates():
    curated = orun.load_list(DATA_DIR / "opportunities.yaml")
    assert {"gsoc", "outreachy", "lfx"} <= {p.id for p in curated.programs}
    assert all(p.deadline is None and p.opens_at is None for p in curated.programs)
    assert curated.checks == {"gsoc": "gsoc", "outreachy": "outreachy", "mlh-hackathons": "mlh"}


def test_closing_soon():
    o = base("x").model_copy(update={"deadline": datetime(2027, 1, 1, tzinfo=UTC)})
    assert orun.closing_soon(o, NOW) and not orun.closing_soon(o, datetime(2026, 12, 1, tzinfo=UTC))


def test_full_run_offline(tmp_path):
    seen = []

    def handler(req: httpx.Request) -> httpx.Response:
        url = str(req.url)
        seen.append(req.headers.get("authorization"))
        if url.endswith("/robots.txt"):
            return httpx.Response(404)
        for prefix, name in {
            readers.GSOC_API: "gsoc_programs.json",
            readers.OUTREACHY: "outreachy_apply.html",
            "https://www.mlh.com/seasons/2027/events": "mlh_events.html",
            readers.GITHUB_SEARCH: "github_issues.json",
        }.items():
            if url.startswith(prefix):
                return httpx.Response(200, text=read(name))
        return httpx.Response(404)

    client = PoliteClient(
        "JobScoop/test", transport=httpx.MockTransport(handler), sleep=lambda s: None
    )
    with client:
        items, report = orun.collect(client, DATA_DIR / "opportunities.yaml", NOW, github_token="t")
    assert report.problems == []
    assert {"GSoC", "Outreachy", "MLH"} <= set(report.checked)
    kinds = {o.kind for o in items}
    assert {"open_source", "hackathon", "issue", "fellowship"} <= kinds
    assert "Bearer t" in seen  # the token goes only to GitHub
    out = tmp_path / "opportunities.json"
    orun.write(out, items, report, NOW)
    data = json.loads(out.read_text(encoding="utf-8"))
    assert data["count"] == len(items) and data["closing_days"] == 14
