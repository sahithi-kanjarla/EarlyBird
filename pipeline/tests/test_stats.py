from datetime import UTC, datetime, timedelta

from pipeline import stats
from pipeline.models import Company, Job
from pipeline.state import State

NOW = datetime(2026, 12, 22, 12, 0, tzinfo=UTC)


def job(i, ats="workable", place="Bengaluru, Karnataka, India", kind="full_time", age=1):
    seen = NOW - timedelta(hours=age)
    return Job(
        id=f"{ats}:acme:{i}",
        company_id="acme.com",
        title="Engineer",
        type=kind,
        locations=[place],
        apply_url="https://apply.workable.com/j/X",
        posted_at=seen,
        first_seen_at=seen,
        last_seen_at=NOW,
        source=ats,
    )


def test_stats_count_systems_india_and_early_career():
    companies = [
        Company(id="acme.com", name="Acme", ats="workable", ats_slug="acme", ats_linked=True)
    ]
    st = State(
        jobs={
            j.id: j
            for j in [
                job(1),
                job(2, place="Berlin, Germany", kind="internship", age=30),
                job(3, place="Remote", kind="new_grad"),
                job(4, place="Hyderabad"),
            ]
        }
    )
    st.jobs["workable:acme:4"].closed_at = NOW  # closed jobs are not counted
    s = stats.compute(companies, st, NOW)
    assert s.companies == {"workable": 1} and s.verified == {"workable": 1}
    assert s.open_jobs == {"workable": 3} and s.fresh_24h == {"workable": 2}
    assert s.india == 1 and s.india_fresh == 1
    assert s.early == {"internship": 1, "new_grad": 1} and s.early_fresh["internship"] == 0
    text = "\n".join(stats.lines(s))
    assert "| workable | 1 | 1 | 3 | 2 |" in text and "India jobs: 1 open" in text
    assert s.active_boards == 1 and "checks about 1 of 1" in text


def test_india_matches_cities_not_words_inside_others():
    assert stats.in_india(job(1, place="Pune"))
    assert not stats.in_india(job(1, place="Indianapolis, IN"))


def test_feed_lines_count_the_site_jobs_by_system():
    feed = {
        "jobs": [
            {"source": "keka", "posted_at": "2026-12-22T00:00:00Z"},
            {"source": "keka", "posted_at": "2026-12-22T00:00:00Z"},
            {"source": "kula"},
        ],
        "companies": {"a.com": {}, "b.com": {}},
    }
    text = "\n".join(stats.feed_lines(feed))
    assert "3 jobs from 2 companies" in text and "By system: keka 2, kula 1" in text
    assert "(age unknown): 1: kula 1" in text
