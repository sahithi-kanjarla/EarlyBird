from datetime import UTC, datetime

from pipeline.fetchers import FETCHERS
from pipeline.models import Company

NOW = datetime(2026, 12, 21, 14, 0, tzinfo=UTC)


def company(ats, slug, domain="example.com"):
    return Company(id=domain, name=slug, ats=ats, ats_slug=slug)


def test_greenhouse_first_fetch_gets_descriptions(client, fake_ats):
    res = FETCHERS["greenhouse"](client, company("greenhouse", "stripe", "stripe.com"), NOW, set())
    assert res.status == "ok" and len(res.jobs) == 5
    j = res.jobs[0]
    assert j.id.startswith("greenhouse:stripe:") and j.company_id == "stripe.com"
    assert j.posted_at and j.posted_at.tzinfo is not None
    assert j.description and "&lt;" not in j.description and "<div" not in j.description
    assert len(j.description) <= 1010
    assert any(x.type == "internship" for x in res.jobs)  # "Finance & Strategy Intern"
    # 5 new ids is under the one-by-one limit, so each description is fetched by id
    assert sum("/jobs/" in c for c in fake_ats.calls) == 5


def test_greenhouse_known_jobs_skip_description_calls(client, fake_ats):
    first = FETCHERS["greenhouse"](client, company("greenhouse", "groww"), NOW, set())
    known = {j.id for j in first.jobs}
    fake_ats.calls.clear()
    again = FETCHERS["greenhouse"](client, company("greenhouse", "groww"), NOW, known)
    assert again.status == "ok" and all(j.description is None for j in again.jobs)
    assert not any("/jobs/" in c or "content=" in c for c in fake_ats.calls)


def test_lever_parses_postings(client):
    res = FETCHERS["lever"](client, company("lever", "palantir"), NOW, set())
    assert res.status == "ok" and len(res.jobs) == 5
    assert all(j.apply_url.host == "jobs.lever.co" for j in res.jobs)
    assert any(j.type == "internship" for j in res.jobs)
    assert {j.remote for j in res.jobs} <= {"onsite", "hybrid", "remote"}


def test_lever_empty_board(client):
    res = FETCHERS["lever"](client, company("lever", "spotify"), NOW, set())
    assert res.status == "empty" and res.fetched


def test_ashby_parses_salary_and_intern_title(client):
    res = FETCHERS["ashby"](client, company("ashby", "ramp"), NOW, set())
    assert res.status == "ok"
    titles = {j.title: j for j in res.jobs}
    assert titles["Risk Strategy Intern"].type == "internship"
    assert any(j.salary and j.salary.min for j in res.jobs)


def test_unknown_slugs_are_not_found(client):
    for ats in FETCHERS:
        res = FETCHERS[ats](client, company(ats, "nope-404"), NOW, set())
        assert res.status == "not_found" and not res.fetched
