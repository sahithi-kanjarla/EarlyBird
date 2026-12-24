from datetime import UTC, datetime, timedelta

from pipeline.fetchers.base import BoardResult
from pipeline.freshness import age_label, is_fresh, merge_duplicates
from pipeline.models import Company, Job
from pipeline.state import State, load, merge, save

T0 = datetime(2026, 12, 20, 12, 0, tzinfo=UTC)
CO = Company(id="acme.com", name="Acme", ats="ashby", ats_slug="acme")


def job(jid, title="Backend Engineer", posted=None, now=T0, **kw):
    return Job(
        id=f"ashby:acme:{jid}",
        company_id="acme.com",
        title=title,
        apply_url=f"https://jobs.ashbyhq.com/acme/{jid}",
        posted_at=posted,
        first_seen_at=now,
        last_seen_at=now,
        source="ashby",
        **kw,
    )


def run(state, jobs, now, status="ok"):
    res = BoardResult("ashby", "acme", status, jobs)
    return merge(state, [(CO, res)], now)


def test_first_fetch_is_baseline_and_rerun_has_no_duplicates():
    s = State()
    r1 = run(s, [job("1", posted=T0 - timedelta(days=5)), job("2", posted=T0)], T0)
    assert len(r1.new) == 2 and all(j.baseline for j in s.jobs.values())
    t1 = T0 + timedelta(hours=2)
    r2 = run(s, [job("1", now=t1), job("2", now=t1)], t1)
    assert r2.new == [] and r2.seen == 2 and len(s.jobs) == 2
    assert s.jobs["ashby:acme:1"].first_seen_at == T0
    assert s.jobs["ashby:acme:1"].last_seen_at == t1


def test_missing_job_is_closed_and_failed_fetch_closes_nothing():
    s = State()
    run(s, [job("1"), job("2")], T0)
    t1 = T0 + timedelta(hours=1)
    run(s, [], t1, status="error")
    assert s.jobs["ashby:acme:2"].closed_at is None
    r = run(s, [job("1", now=t1)], t1)
    assert r.closed == ["ashby:acme:2"] and s.jobs["ashby:acme:2"].closed_at == t1
    assert s.boards["ashby:acme"].misses == 0


def test_a_throttled_board_is_not_a_missed_one():
    s = State()
    for error, misses in (("HTTP 429", 0), ("HTTP 500", 1)):
        merge(
            s,
            [
                (
                    Company(id="acme.com", name="Acme", ats="workable", ats_slug="acme"),
                    BoardResult("workable", "acme", "error", error=error),
                )
            ],
            T0,
        )
        assert s.boards["workable:acme"].misses == misses


def test_repost_keeps_original_first_seen():
    s = State()
    run(s, [job("1"), job("9", title="Designer")], T0)
    run(s, [job("9", title="Designer")], T0 + timedelta(days=1))  # job 1 closes
    t2 = T0 + timedelta(days=3)
    r = run(s, [job("2", now=t2), job("9", title="Designer", now=t2)], t2)
    new = s.jobs["ashby:acme:2"]
    assert r.reposts == ["ashby:acme:2"] and new.is_repost and new.first_seen_at == T0
    assert not is_fresh(new, 24, t2)


def test_freshness_rules():
    now = T0 + timedelta(hours=30)
    s = State()
    run(
        s,
        [job("old", posted=T0 - timedelta(days=3)), job("new", posted=T0 + timedelta(hours=29))],
        T0,
    )
    # baseline jobs: only the ATS date counts
    assert not is_fresh(s.jobs["ashby:acme:old"], 24, now)
    assert is_fresh(s.jobs["ashby:acme:new"], 24, now)
    # a job first seen on a later run, with no ATS date, is fresh by first_seen_at
    run(s, [job("old"), job("new"), job("later", now=now)], now)
    later = s.jobs["ashby:acme:later"]
    assert not later.baseline and is_fresh(later, 24, now)
    assert not is_fresh(later, 24, now + timedelta(hours=25))
    assert age_label(later, now + timedelta(hours=2)) == "2h ago"


def test_baseline_job_without_date_is_never_fresh():
    s = State()
    run(s, [job("1")], T0)
    assert not is_fresh(s.jobs["ashby:acme:1"], 24, T0)
    assert age_label(s.jobs["ashby:acme:1"], T0) == "date unknown"


def test_merge_duplicates_joins_cities():
    a = job("1", posted=T0, locations=["Bengaluru"], department="Eng")
    b = job(
        "2",
        title="Backend Engineer ",
        posted=T0 + timedelta(hours=1),
        locations=["Hyderabad"],
        department="Eng",
    )
    c = job("3", title="Designer", locations=["Pune"])
    out = merge_duplicates([b, a, c])
    assert len(out) == 2
    main = next(j for j in out if j.title.startswith("Backend"))
    assert main.id == "ashby:acme:1" and main.locations == ["Bengaluru", "Hyderabad"]


def test_save_and_load_round_trip(tmp_path):
    s = State()
    run(s, [job("1", posted=T0)], T0)
    path = tmp_path / "state.json.gz"
    save(s, path)
    assert load(path) == s
    assert load(tmp_path / "missing.json.gz") == State()


def test_a_board_read_only_in_part_closes_no_older_jobs():
    s = State()
    old, new = T0 - timedelta(days=9), T0 - timedelta(days=1)
    run(s, [job("old", posted=old), job("new", posted=new)], T0)
    part = BoardResult("ashby", "acme", "ok", [job("x", posted=T0)])
    part.read_back_to = T0 - timedelta(days=8)
    merge(s, [(CO, part)], T0 + timedelta(hours=1))
    assert s.jobs["ashby:acme:old"].closed_at is None  # older than what was read
    assert s.jobs["ashby:acme:new"].closed_at  # it should have been in the list


def test_a_full_board_must_say_empty_twice_before_its_jobs_close():
    s = State()
    run(s, [job(str(n)) for n in range(6)], T0)
    r = run(s, [], T0 + timedelta(hours=1), status="empty")
    assert r.closed == [] and s.boards["ashby:acme"].last_status == "empty once"
    r = run(s, [], T0 + timedelta(hours=2), status="empty")
    assert len(r.closed) == 6


def test_jobs_of_a_board_that_failed_for_days_close_and_come_back():
    s = State()
    run(s, [job("1")], T0)
    for n in range(5):
        assert run(s, [], T0 + timedelta(hours=n + 1), status="error").closed == []
    late = T0 + timedelta(days=3)
    assert run(s, [], late, status="error").closed == ["ashby:acme:1"]
    back = late + timedelta(days=1)
    r = run(s, [job("1", now=back), job("2", now=back)], back)  # "2": same title, really new
    assert r.reposts == []
    again = s.jobs["ashby:acme:1"]
    assert r.reopened == ["ashby:acme:1"] and again.first_seen_at == T0 and not again.closed_at
