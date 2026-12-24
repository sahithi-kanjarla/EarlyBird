"""Opportunity readers against pages recorded live on 2026-12-22, plus the full run
through the real fetch code on a mock network."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest

from pipeline.config import DATA_DIR
from pipeline.http import PoliteClient
from pipeline.opportunities import deadlines, feeds, readers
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
    own = {k: v for k, v in curated.checks.items() if v not in ("page", "link")}
    assert own == {"gsoc": "gsoc", "outreachy": "outreachy", "mlh-hackathons": "mlh"}
    assert all(p.what and p.org and p.url.startswith("https://") for p in curated.programs)
    # Sites we may not read are links only.
    for name in ("devpost", "unstop", "devfolio"):
        assert "browse" in next(p for p in curated.programs if p.id == name).tags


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
            feeds.ML_CONTESTS: "ml_contests.json",
            feeds.CODEFORCES: "codeforces.json",
            feeds.FOSS_UNITED: "foss_united.html",
            feeds.CONFS.format(year=2027, topic="python"): "confs_python.json",
            feeds.PAPERS.format(file="AI/icml"): "icml.yml",
        }.items():
            if url.startswith(prefix):
                return httpx.Response(200, text=read(name))
        assert "devpost" not in url and "unstop" not in url  # links only
        if "raw.githubusercontent.com" in url:
            return httpx.Response(200, text="[]")
        if "season.kde.org" in url:
            return httpx.Response(404)
        return httpx.Response(200, text="<p>Applications are due January 13, 2027.</p>")

    client = PoliteClient(
        "JobScoop/test", transport=httpx.MockTransport(handler), sleep=lambda s: None
    )
    with client:
        items, report = orun.collect(client, DATA_DIR / "opportunities.yaml", NOW, github_token="t")
    assert report.problems == ["Season of KDE: page gone (HTTP 404), left out"]
    assert "season-of-kde" not in {o.id for o in items}
    spar = next(o for o in items if o.id == "spar")
    assert spar.deadline.date().isoformat() == "2027-01-13" and "due" in spar.deadline_text
    assert next(o for o in items if o.id == "devpost").checked_at is None
    assert {"GSoC", "Outreachy", "MLH"} <= set(report.checked)
    kinds = {o.kind for o in items}
    assert {"open_source", "hackathon", "issue", "competition", "paper", "event"} <= kinds
    assert "Bearer t" in seen  # the token goes only to GitHub
    out = tmp_path / "opportunities.json"
    orun.write(out, items, report, NOW)
    data = json.loads(out.read_text(encoding="utf-8"))
    assert data["count"] == len(items) and data["closing_days"] == 14


# ---- open lists (recorded or trimmed on 2026-12-22) ----


def test_ml_contests_keeps_open_ones_and_uses_the_entry_date():
    got = {o.name: o for o in feeds.ml_contests(read("ml_contests.json"), NOW)}
    assert "Optimize a Trading Agent on Live Market Data" not in got  # closed in October
    bowl = got["NFL Big Data Bowl 2027"]
    assert bowl.pay == "Prizes: $100,000" and "ref=mlcontests" not in bowl.url
    assert bowl.deadline.date().isoformat() == "2027-01-06"
    assert bowl.who == "" and bowl.grad_ok is None  # the list does not say


def test_codeforces_contests():
    got = feeds.codeforces(read("codeforces.json"), NOW)
    assert len(got) == 5 and "Good Bye 2026" in [o.name for o in got]
    assert [o.starts_at for o in got] == sorted(o.starts_at for o in got)
    assert all(o.starts_at > NOW and o.cost == "Free" for o in got)


def test_conferences_in_india_or_online_and_calls_for_talks():
    rows = [
        {"name": "PyA", "url": "https://a", "startDate": "2027-02-01", "city": "Pune",
         "country": "India", "cfpUrl": "https://a/cfp", "cfpEndDate": "2027-01-05"},
        {"name": "PyB", "url": "https://b", "startDate": "2027-02-01", "online": True},
        {"name": "PyC", "url": "https://c", "startDate": "2027-02-01", "city": "Oslo",
         "country": "Norway"},
    ]  # fmt: skip
    got = feeds.conferences(json.dumps(rows), "python", NOW)
    assert [(o.kind, o.location) for o in got] == [
        ("event", "Pune, India"),
        ("talk", "Pune, India"),
        ("event", "Online"),
    ]


def test_paper_deadline_uses_its_time_zone():
    (icml,) = feeds.papers(read("icml.yml"), "AI", NOW)
    # 14 Jan 23:59 "anywhere on Earth" is 15 Jan 11:59 UTC.
    assert icml.deadline == datetime(2027, 1, 15, 11, 59, 59, tzinfo=UTC)
    assert icml.deadline_label == "Abstract due" and icml.name.startswith("ICML 2027")


def test_foss_united_events():
    got = feeds.foss_united(read("foss_united.html"), NOW)
    assert "FOSS Meetup Delhi" in [o.name for o in got]
    delhi = next(o for o in got if o.name == "FOSS Meetup Delhi")
    assert delhi.location == "Delhi, India" and delhi.url == "https://fossunited.org/c/delhi/jan-27"


@pytest.mark.parametrize(
    ("page", "day"),
    [
        ("<p>Fellow applications: December 16, 2026 to January 13, 2027.</p>", None),
        ("<p>Applications close on January 13, 2027 (AoE).</p>", "2027-01-13"),
        ("<p>The deadline to apply is 5th March 2027.</p>", "2027-03-05"),
        ("<h3>Application deadline</h3><p>10 Jan 2027</p>", "2027-01-10"),
        ("<p>Apply by 2027-02-01. Decisions by 1 April 2027.</p>", "2027-02-01"),
        ("<p>Applications open 16 Dec 2026 and close 13 Jan 2027.</p>", "2027-01-13"),
        ("<p>The deadline was 3 May 2026.</p>", None),
        ("<p>Apply by January 13.</p>", None),  # no year: not guessed
        ("<script>deadline: January 13, 2027</script><p>Hello.</p>", None),
    ],
)
def test_deadline_from_a_page(page, day):
    got = deadlines.read_page(page, NOW)
    assert (got.deadline.date().isoformat() if got.deadline else None) == day
    assert not day or (got.quote and got.state == "open")


@pytest.mark.parametrize(
    ("page", "state"),
    [
        ("<p>Applications are currently closed.</p>", "closed"),
        ("<p>The deadline was 3 May 2026.</p>", "closed"),
        ("<p>Applications are now open.</p>", "open"),
        ("<p>We review applications on a rolling basis.</p>", "open"),
        ("<p>YC is accepting applications for Spring 2027. Apply by February 22.</p>", "open"),
        ("<p>We are not accepting applications.</p>", "closed"),
        ("<p>Applications will open soon.</p>", "unknown"),
        ("<p>Applications open in March.</p>", "unknown"),
        ("<p>Welcome to our program.</p>", "unknown"),
        # Two tracks that disagree: we can't tell which one is meant.
        ("<p>Track A applications are closed.</p><p>Applications are now open.</p>", "unknown"),
    ],
)
def test_status_comes_only_from_what_the_page_says(page, state):
    got = deadlines.read_page(page, NOW)
    assert got.state == state and got.deadline is None
    assert bool(got.quote) == (state != "unknown")


def test_new_items_are_remembered(tmp_path):
    path = tmp_path / "seen.json"
    a, b = base("a"), base("b")
    orun.mark_new([a], path, NOW)
    assert a.first_seen_at is None  # first run: nothing counts as new
    later = NOW + timedelta(days=1)
    orun.mark_new([a, b], path, later)
    assert a.first_seen_at is None and b.first_seen_at == later
    orun.mark_new([b], path, later + timedelta(days=3))
    assert b.first_seen_at == later


def test_a_link_only_program_is_kept_and_never_opened(tmp_path):
    path = tmp_path / "o.yaml"
    path.write_text(
        "programs:\n  - {id: x, name: X, url: 'https://x.example/', kind: hiring, check: link}\n",
        encoding="utf-8",
    )
    curated = orun.load_list(path)
    report = orun.Report()
    # No client at all: opening the page would fail.
    got = orun.check_page(None, curated.programs[0], curated, report, NOW)
    assert got.status == "unknown" and got.checked_at is None and got.unconfirmed == orun.BLOCKS
    assert not report.problems


def _site(status: int, text: str = "") -> PoliteClient:
    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(404 if req.url.path == "/robots.txt" else status, text=text)

    return PoliteClient("x", transport=httpx.MockTransport(handler), sleep=lambda _: None)


def test_unconfirmed_says_why_and_all_year_things_need_a_page_that_answers():
    p = base("x")
    curated = orun.Curated([p], {}, {}, {})

    def check(o, status, text=""):
        return orun.check_page(_site(status, text), o, curated, orun.Report(), NOW)

    assert check(p, 200, "<p>Hello.</p>").unconfirmed == orun.NO_DATE
    refused = check(p, 403)
    assert refused.unconfirmed == orun.NO_ANSWER and refused.checked_at is None
    course = p.model_copy(update={"always": True})
    assert check(course, 200).status == "open"
    assert check(course, 403).status == "unknown"  # not confirmed, so not called open


def test_a_failed_check_keeps_the_last_answer_for_a_week():
    day = timedelta(days=1)
    due = NOW + 20 * day
    old = base("x").model_copy(
        update={"status": "open", "deadline": due, "checked_at": NOW - 2 * day}
    )
    listed = old.model_copy(update={"id": "ml:https://a"})
    failed = base("x").model_copy(update={"unconfirmed": orun.NO_ANSWER})
    down = orun.Report(problems=["ML Contests: HTTP 500"])
    got = orun.keep_last([failed], [old, listed], down, NOW)
    assert [(o.id, o.deadline) for o in got] == [("x", due), ("ml:https://a", due)]
    # The list answered and the item is not on it any more: it stays out.
    assert len(orun.keep_last([failed], [old, listed], orun.Report(), NOW)) == 1
    # Too old to trust, or a page that answered today and no longer says it is open.
    assert orun.keep_last([failed], [old], down, NOW + 8 * day)[0].status == "unknown"
    today = base("x").model_copy(update={"checked_at": NOW, "unconfirmed": orun.NO_DATE})
    assert orun.keep_last([today], [old], down, NOW)[0].status == "unknown"
