from datetime import UTC, datetime, timedelta

from pipeline import jobs, region
from pipeline.models import Company, Job
from pipeline.state import State

NOW = datetime(2026, 12, 22, 12, 0, tzinfo=UTC)


def job(i, places, remote="unknown", scope="unknown"):
    return Job(
        id=f"lever:acme:{i}",
        company_id="acme.com",
        title=f"Engineer {i}",
        locations=places,
        remote=remote,
        remote_scope=scope,
        apply_url="https://jobs.lever.co/acme/x",
        posted_at=NOW - timedelta(hours=2),
        first_seen_at=NOW - timedelta(hours=2),
        last_seen_at=NOW,
        source="lever",
    )


CASES = [
    (job(1, ["Bengaluru, Karnataka"]), True),  # an Indian city
    (job(2, ["San Francisco, CA", "Hyderabad, India"]), True),  # one of its places
    (job(3, ["Remote - India"], "remote", "india"), True),
    (job(4, ["Remote - Worldwide"], "remote", "global"), True),
    (job(5, ["Remote (APAC)"], "remote"), True),
    (job(6, ["Remote"], "remote"), False),  # from where is not said: no evidence
    (job(7, ["Remote - US"], "remote", "us_only"), False),
    (job(8, ["Berlin, Germany"]), False),
    (job(9, ["Singapore"], "hybrid"), False),  # Asia, but not remote
    (job(10, ["Anywhere in UK"], "remote"), False),
    (job(11, ["International - Europe only"], "remote"), False),
    (job(12, ["Anywhere - remote US"], "remote"), False),
    (job(13, ["Global (Remote)", "Dubai"], "remote"), True),
    (job(14, ["Hyderabad, Pakistan"]), False),
    (job(15, ["Mohali Office"]), True),
    (job(16, ["IND, Remote"], "remote"), True),
    (job(17, ["Remote, Indiana"], "remote"), False),
]


def test_open_to_india():
    for j, expected in CASES:
        assert region.open_to_india(j) is expected, j.locations
    assert all(region.keep(j, "all") for j, _ in CASES)


def test_feed_keeps_only_jobs_open_to_india_but_state_keeps_all():
    st = State(jobs={j.id: j for j, _ in CASES})
    companies = {"acme.com": Company(id="acme.com", name="Acme", ats="lever", ats_slug="acme")}
    kept = {j.id for j in jobs.feed(st, companies, NOW, "india")}
    assert kept == {j.id for j, ok in CASES if ok}
    assert len(jobs.feed(st, companies, NOW, "all")) == len(CASES)
    assert len(st.jobs) == len(CASES)


def test_region_setting(monkeypatch, tmp_path):
    from pipeline.config import load_settings

    monkeypatch.delenv("JOBSCOOP_REGION", raising=False)
    assert load_settings(tmp_path / "none.env").region == "india"
    monkeypatch.setenv("JOBSCOOP_REGION", "All")
    assert load_settings(tmp_path / "none.env").region == "all"


def test_indiana_is_not_india():
    assert not region.in_india(job(1, ["Indianapolis"], "remote", "india"))
    assert not region.in_india(job(2, ["Utah", "Indiana"], "remote", "india"))
    assert region.in_india(job(3, ["Indiana", "India"], "remote", "india"))
