"""End-to-end runs against the offline fixture server."""

import json
from datetime import UTC, datetime, timedelta

import httpx

from pipeline import jobs
from pipeline.companies import add_new, load_watchlist, merge_lists, resolve_watchlist
from pipeline.http import PoliteClient
from pipeline.links import board_from_url, boards_in, find_board
from pipeline.models import Company, Job
from pipeline.state import load, save
from pipeline.verify import verify

NOW = datetime(2026, 12, 21, 14, 0, tzinfo=UTC)
COMPANIES = [
    Company(id="stripe.com", name="Stripe", ats="greenhouse", ats_slug="stripe", ats_linked=True),
    Company(id="palantir.com", name="Palantir", ats="lever", ats_slug="palantir", ats_linked=True),
    Company(id="ramp.com", name="Ramp", ats="ashby", ats_slug="ramp"),
    Company(id="gone.example", name="Gone", ats="ashby", ats_slug="gone-404"),
]


def do_run(client, tmp_path, now, check_all=True, always=None):
    return jobs.run(
        client,
        COMPANIES,
        tmp_path / "s.json.gz",
        tmp_path / "jobs.json",
        now,
        check_all=check_all,
        always=always,
    )


def test_schedule_checks_quiet_boards_every_12_hours(client, fake_ats, tmp_path):
    quiet_day = NOW + timedelta(days=60)  # by then no board has a job posted that week
    do_run(client, tmp_path, quiet_day, check_all=False)
    report, _ = do_run(client, tmp_path, quiet_day + timedelta(hours=1), check_all=False)
    assert report.skipped_quiet == 3  # three quiet boards; the failing one is retried
    assert report.boards == {"not_found": 1}

    report, _ = do_run(
        client, tmp_path, quiet_day + timedelta(hours=2), check_all=False, always={"ashby:ramp"}
    )
    assert report.boards == {"ok": 1, "not_found": 1}  # the watchlist board always runs

    fake_ats.edit[("lever", "palantir")] = lambda js: [{**js[0], "id": "brand-new"}, *js]
    # 17 hours on, every quiet board is overdue whatever its slot (ramp ran at +2h)
    report, _ = do_run(client, tmp_path, quiet_day + timedelta(hours=17), check_all=False)
    assert report.boards["ok"] == 3 and report.skipped_quiet == 0
    st = load(tmp_path / "s.json.gz")
    assert st.boards["lever:palantir"].last_new_at == quiet_day + timedelta(hours=17)
    report, _ = do_run(client, tmp_path, quiet_day + timedelta(hours=18), check_all=False)
    assert report.boards["ok"] == 1  # palantir posted something new: checked every run


def test_a_board_with_a_fresh_posting_is_active_from_the_first_visit(client, fake_ats, tmp_path):
    """Its next job is found at the next run, not up to 12 hours later."""
    when = NOW.replace(tzinfo=None).isoformat() + "Z"
    fake_ats.edit[("ashby", "ramp")] = lambda js: [{**js[0], "publishedAt": when}, *js[1:]]
    later = NOW + timedelta(days=6)  # only ramp's edited job is under a week old by then
    do_run(client, tmp_path, later, check_all=False)
    st = load(tmp_path / "s.json.gz")
    assert st.boards["ashby:ramp"].last_new_at == NOW
    assert jobs.due(st.boards["ashby:ramp"], later + timedelta(hours=1), "ashby:ramp")

    # a history saved before this rule: asked once at the next run, whatever its slot
    st.boards["ashby:ramp"].last_new_at = None
    assert "ashby:ramp" in jobs.unmarked(st, later)


def test_quiet_boards_are_spread_over_twelve_hourly_runs():
    from collections import Counter

    from pipeline.state import BoardState

    keys = [f"ashby:company-{i}" for i in range(4800)]
    per_slot = Counter(jobs.slot(k) for k in keys)
    assert set(per_slot) == set(range(jobs.SLOTS)) and min(per_slot.values()) > 300
    last = NOW - timedelta(hours=6)
    quiet = BoardState(first_ok_at=last, last_ok_at=last, last_status="ok")
    # over one day of hourly runs, each quiet board is checked in its own slot only
    for key in keys[:50]:
        runs = [NOW.replace(hour=h) for h in range(24)]
        hits = [r.hour for r in runs if jobs.due(quiet, r, key) and r - last < timedelta(hours=13)]
        assert hits and all(h % jobs.SLOTS == jobs.slot(key) for h in hits)
    assert not jobs.due(quiet.model_copy(update={"last_ok_at": NOW - timedelta(minutes=30)}), NOW)
    assert jobs.due(quiet.model_copy(update={"last_ok_at": NOW - timedelta(hours=13)}), NOW, "k")


def test_first_run_writes_feed_and_rerun_adds_nothing(client, tmp_path):
    report, feed = do_run(client, tmp_path, NOW)
    assert report.boards == {"ok": 3, "not_found": 1}
    assert len(report.merge.new) == 15
    data = json.loads((tmp_path / "jobs.json").read_text(encoding="utf-8"))
    assert data["count"] == len(feed) and set(data["companies"]) <= {
        "stripe.com",
        "palantir.com",
        "ramp.com",
    }
    ids = [j["id"] for j in data["jobs"]]
    assert len(ids) == len(set(ids))
    first = data["jobs"][0]
    assert "description" not in first and "verify_reasons" not in first
    detail = json.loads(
        (tmp_path / "details" / f"{first['shard']:02d}.json").read_text(encoding="utf-8")
    )[first["id"]]
    assert detail["verify_reasons"] and detail["description"]

    report2, feed2 = do_run(client, tmp_path, NOW + timedelta(hours=1))
    assert report2.merge.new == [] and report2.merge.closed == []
    assert [j.id for j in feed2] == [j.id for j in feed]
    assert len(load(tmp_path / "s.json.gz").jobs) == 15


def test_removed_job_is_closed_and_leaves_feed(client, fake_ats, tmp_path):
    do_run(client, tmp_path, NOW)
    removed = {}

    def drop_first(jobs_list):
        removed["id"] = jobs_list[0]["id"]
        return jobs_list[1:]

    fake_ats.edit[("ashby", "ramp")] = drop_first
    report, feed = do_run(client, tmp_path, NOW + timedelta(hours=1))
    gone = f"ashby:ramp:{removed['id']}"
    assert report.merge.closed == [gone]
    assert gone not in {j.id for j in feed}
    assert load(tmp_path / "s.json.gz").jobs[gone].closed_at is not None


def test_first_run_trusts_only_ats_dates(client, tmp_path):
    _, feed = do_run(client, tmp_path, NOW)
    for j in feed:
        assert j.baseline
    # nothing in the fixtures was published within 24h of NOW except what the ATS says
    fresh = [j for j in feed if jobs.is_fresh(j, 24, NOW)]
    assert all(j.posted_at and NOW - j.posted_at <= timedelta(hours=24) for j in fresh)


def test_verification_needs_a_linked_board(client, tmp_path):
    _, feed = do_run(client, tmp_path, NOW)
    stripe = [j for j in feed if j.company_id == "stripe.com"]
    ramp = [j for j in feed if j.company_id == "ramp.com"]
    assert stripe and all(j.verified for j in stripe)
    assert ramp and not any(j.verified for j in ramp)
    assert any("not yet confirmed" in r for r in ramp[0].verify_reasons)


def test_scam_flags_block_verification():
    co = COMPANIES[0]
    job = jobs.Job(
        id="greenhouse:stripe:1",
        company_id="stripe.com",
        title="Data Entry",
        description="Pay a registration fee. Contact us on WhatsApp.",
        apply_url="https://stripe.com/jobs/1",
        first_seen_at=NOW,
        last_seen_at=NOW,
        source="greenhouse",
    )
    checked = verify(job, co)
    assert not checked.verified
    assert any("fee" in r for r in checked.verify_reasons)
    assert any("WhatsApp" in r for r in checked.verify_reasons)


def test_board_detection_from_html():
    html = """
      <a href="https://jobs.lever.co/acme">Jobs</a>
      <script src="https://boards.greenhouse.io/embed/job_board/js?for=acmeco"></script>
      <a href="https://jobs.ashbyhq.com/Acme%20Labs/embed">x</a>
    """
    found = boards_in(html)
    assert ("lever", "acme") in found and ("greenhouse", "acmeco") in found
    assert ("ashby", "Acme Labs") in found
    assert ("greenhouse", "embed") not in found
    assert board_from_url("https://job-boards.eu.greenhouse.io/groww/jobs/1") == (
        "greenhouse",
        "groww",
    )


def test_find_board_follows_careers_link():
    pages = {
        "/": '<a href="/company/careers">We are hiring</a>',
        "/company/careers": '<iframe src="https://jobs.ashbyhq.com/acme"></iframe>',
    }

    def handler(req):
        body = pages.get(req.url.path)
        return httpx.Response(200, text=body) if body else httpx.Response(404)

    with PoliteClient("t", transport=httpx.MockTransport(handler), sleep=lambda s: None) as c:
        assert find_board(c, "https://acme.test/") == ("ashby", "acme")


def test_watchlist_resolves_and_takes_priority(tmp_path, client):
    profile = tmp_path / "profile.yaml"
    profile.write_text(
        "watchlist:\n"
        "  - name: Sarvam\n    website: https://www.sarvam.ai\n"
        "    careers_url: https://jobs.ashbyhq.com/sarvam\n"
        "  - name: No Site\n    careers_url: https://jobs.lever.co/cred\n",
        encoding="utf-8",
    )
    companies, problems = resolve_watchlist(client, load_watchlist(profile))
    assert [(c.id, c.ats, c.ats_slug, c.ats_linked) for c in companies] == [
        ("sarvam.ai", "ashby", "sarvam", True)
    ]
    assert problems and "website" in problems[0]
    merged = merge_lists(
        companies, [Company(id="other.ai", name="X", ats="ashby", ats_slug="SARVAM")]
    )
    assert len(merged) == 1 and merged[0].id == "sarvam.ai"


def test_rebuild_writes_the_same_feed_without_fetching(client, tmp_path):
    _, first = do_run(client, tmp_path, NOW)
    before = json.loads((tmp_path / "jobs.json").read_text(encoding="utf-8"))
    (tmp_path / "jobs.json").unlink()
    done = jobs.rebuild(COMPANIES, tmp_path / "s.json.gz", tmp_path / "jobs.json")
    assert done == (NOW, len(first))  # dated at the last check, not at the rebuild
    assert json.loads((tmp_path / "jobs.json").read_text(encoding="utf-8")) == before
    assert jobs.rebuild(COMPANIES, tmp_path / "none.json.gz", tmp_path / "x.json") is None


def test_fetches_stay_about_an_hour_apart(tmp_path):
    path = tmp_path / "last_fetch.json"
    assert jobs.fetch_due(path, NOW)
    jobs.save_last_fetch(path, NOW)
    assert not jobs.fetch_due(path, NOW + timedelta(minutes=30))
    assert jobs.fetch_due(path, NOW + timedelta(minutes=55))


def test_runs_close_together_do_not_ask_the_same_boards_again(tmp_path):
    path = tmp_path / "last_fetch.json"
    assert jobs.fetch_mode(path, NOW) == "true"
    path.write_text(json.dumps({"fetched_at": NOW.isoformat()}))  # as saved before `quick_at`
    at = lambda minutes: NOW + timedelta(minutes=minutes)  # noqa: E731
    assert jobs.fetch_mode(path, at(10)) == "false"
    assert jobs.fetch_mode(path, at(25)) == "quick"
    jobs.save_last_fetch(path, at(25), quick=True)
    assert jobs.fetch_mode(path, at(40)) == "false"
    assert jobs.fetch_mode(path, at(55)) == "true"  # a quick fetch does not count as a full one


def test_a_board_that_keeps_failing_is_asked_once_a_day(client, tmp_path):
    for n in range(5):
        do_run(client, tmp_path, NOW + timedelta(hours=n))
    report, _ = do_run(client, tmp_path, NOW + timedelta(hours=5))
    assert report.skipped_dead == 1 and "not_found" not in report.boards
    report, _ = do_run(client, tmp_path, NOW + timedelta(hours=29))
    assert report.skipped_dead == 0 and report.boards["not_found"] == 1


def test_the_feed_says_how_old_each_kind_of_data_is(tmp_path):
    feed, last = tmp_path / "jobs.json", tmp_path / "last_fetch.json"
    feed.write_text('{"count":0,"jobs":[]}')
    (tmp_path / "news.json").write_text(json.dumps({"generated_at": NOW.isoformat()}))
    jobs.save_last_fetch(last, NOW)
    assert jobs.add_status(feed, last, NOW + timedelta(hours=1)) == []
    status = json.loads(feed.read_text())["data_status"]
    assert set(status) == {"jobs", "news"} and status["jobs"]["max_age_hours"] == 8
    jobs.save_last_fetch(last, NOW + timedelta(hours=9), quick=True)
    assert jobs.add_status(feed, last, NOW + timedelta(hours=9)) == [
        "jobs: last checked 9 hours ago"
    ]


def test_companies_added_by_two_runs_are_both_kept():
    a, b, c, d = COMPANIES
    tagged = a.model_copy(update={"sources": ["yc:W09"]})
    # The run started from a+b and added c; meanwhile someone removed b and added d.
    merged, added = add_new([a, d], [a, b], [tagged, b, c])
    assert [x.id for x in merged] == [a.id, d.id, c.id] and added == 1
    assert merged[0].sources == ["yc:W09"]


def test_hiring_companies_are_those_with_a_job_for_the_region(tmp_path):
    def job(i, company, place):
        return jobs.Job(
            id=f"ashby:x:{i}",
            company_id=company,
            title="Engineer",
            locations=[place],
            apply_url="https://x.test/1",
            first_seen_at=NOW,
            last_seen_at=NOW,
            source="ashby",
        )

    listed = [
        Company(id="old.in", name="Old", ats="keka", ats_slug="old", first_seen_at=NOW),
        Company(
            id="new.in",
            name="New",
            ats="ashby",
            ats_slug="new",
            first_seen_at=NOW + timedelta(days=1),
        ),
        Company(id="us.com", name="US", ats="ashby", ats_slug="us", first_seen_at=NOW),
    ]
    found = [job(1, "old.in", "Pune"), job(2, "new.in", "Noida"), job(3, "us.com", "Austin")]
    path = tmp_path / "hiring.json"
    assert jobs.write_hiring(path, listed, found, NOW, "india") == 2
    rows = json.loads(path.read_text(encoding="utf-8"))["companies"]
    assert [(r["id"], r["roles"], r["board"]) for r in rows] == [
        ("new.in", 1, "https://jobs.ashbyhq.com/new"),
        ("old.in", 1, "https://old.keka.com/careers"),
    ]


def test_a_quick_run_checks_only_boards_with_recent_jobs_for_the_region(client, fake_ats, tmp_path):
    state, feed_file = tmp_path / "s.json.gz", tmp_path / "jobs.json"
    do_run(client, tmp_path, NOW)
    st = load(state)
    for j in st.jobs.values():  # one board has a recent job in India, the others do not
        j.locations = ["Pune"] if j.id.startswith("ashby:ramp:") else ["Austin"]
        j.posted_at = NOW - timedelta(days=1)
    assert jobs.hot_boards(st, NOW) == {"ashby:ramp"}
    save(st, state)

    def quick(minutes):
        when = NOW + timedelta(minutes=minutes)
        return jobs.run(client, COMPANIES, state, feed_file, when, region="india", quick=True)[0]

    assert quick(5).boards == {}  # checked just now
    fake_ats.edit[("ashby", "ramp")] = lambda js: [{**js[0], "id": "brand-new"}, *js]
    report = quick(20)
    assert report.boards == {"ok": 1} and report.merge.new == ["ashby:ramp:brand-new"]
    assert report.merge.closed == []  # boards not asked keep their jobs


def test_staffing_agencies_are_not_shown():
    from pipeline.state import State

    def job(i, company, text):
        return jobs.Job(
            id=f"ashby:{company}:{i}",
            company_id=f"{company}.com",
            title=f"Engineer {i}",
            description=text,
            apply_url="https://x.test/1",
            posted_at=NOW,
            first_seen_at=NOW,
            last_seen_at=NOW,
            source="ashby",
        )

    text = "Our client is a fast-growing startup."
    found = [job(i, "staffing", text) for i in range(3)] + [job(9, "acme", "Build things.")]
    listed = {
        f"{c}.com": Company(id=f"{c}.com", name=c, ats="ashby", ats_slug=c)
        for c in ("staffing", "acme")
    }
    shown = jobs.feed(State(jobs={j.id: j for j in found}), listed, NOW)
    assert [j.company_id for j in shown] == ["acme.com"]


def test_a_quick_run_also_checks_a_company_added_since(client, tmp_path):
    state, feed_file = tmp_path / "state.json.gz", tmp_path / "jobs.json"
    jobs.run(client, COMPANIES[:1], state, feed_file, NOW)
    later = NOW + timedelta(minutes=5)
    report, _ = jobs.run(client, COMPANIES[:2], state, feed_file, later, quick=True)
    assert sum(report.boards.values()) == 1  # only the new one


def test_an_employer_listed_twice_shows_each_job_once():
    def job(company, n, title):
        return Job(
            id=f"lever:{company}:{n}",
            company_id=company,
            title=title,
            locations=["Pune, India"],
            apply_url="https://jobs.lever.co/x",
            first_seen_at=NOW,
            last_seen_at=NOW,
            source="lever",
        )

    names = {"coupang.com": "Coupang", "coupang.jobs": "Coupang Jobs", "other.com": "Other"}
    listed = {i: Company(id=i, name=n, ats="lever", ats_slug=n) for i, n in names.items()}
    listed["coupang.com"].ats_linked = True
    found = [job("coupang.com", n, t) for n, t in enumerate(("Data Engineer", "SDE", "Buyer"))]
    found += [job("coupang.jobs", n, t) for n, t in enumerate(("Data Engineer", "SDE", "Cook"))]
    # Not a twin: other startups want the same people in the same city
    found += [job("other.com", n, t) for n, t in enumerate(("SDE", "Data Engineer"))]
    got = [(j.company_id, j.title) for j in jobs.without_twins(found, listed)]
    assert len(got) == 6 and ("coupang.jobs", "Cook") in got and ("other.com", "SDE") in got
    assert ("coupang.jobs", "SDE") not in got
