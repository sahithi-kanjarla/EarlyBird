"""Contract tests: the recorded ATS responses have the fields Phase 1 fetchers will rely on.

If an ATS changes its shape, re-record with `python -m pipeline.tools.record_fixtures`
and these tests show exactly which field moved. Field notes: docs/ats-notes.md.
"""

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

FIX = Path(__file__).parent / "fixtures"
RECORDED = json.loads((FIX / "recorded.json").read_text(encoding="utf-8"))["companies"]


def load(path: str):
    return json.loads((FIX / path).read_text(encoding="utf-8"))


def iso(value: str) -> datetime:
    dt = datetime.fromisoformat(value)
    assert dt.tzinfo is not None, f"expected an offset in {value!r}"
    return dt


@pytest.mark.parametrize("slug", RECORDED["greenhouse"])
def test_greenhouse_listing(slug):
    data = load(f"greenhouse/{slug}.json")
    assert set(data) == {"jobs", "meta"}
    for j in data["jobs"]:
        assert isinstance(j["id"], int)
        assert j["title"] and j["absolute_url"].startswith("https://")
        assert "content" not in j  # the list without ?content=true has no description
        assert iso(j["first_published"]) <= iso(j["updated_at"])
        assert "name" in j["location"]


@pytest.mark.parametrize("slug", RECORDED["greenhouse"])
def test_greenhouse_content_and_single_job(slug):
    full = load(f"greenhouse/{slug}.content.json")
    for j in full["jobs"]:
        assert j["content"].startswith("&lt;")  # HTML, entity-escaped: unescape before use
        assert isinstance(j["departments"], list) and isinstance(j["offices"], list)
    one = load(f"greenhouse/{slug}.job.json")
    assert one["id"] == full["jobs"][0]["id"] and "content" in one
    assert load(f"greenhouse/{slug}.board.json")["name"]


@pytest.mark.parametrize("slug", RECORDED["lever"])
def test_lever_postings(slug):
    jobs = load(f"lever/{slug}.json")
    assert isinstance(jobs, list) and jobs
    for j in jobs:
        assert j["id"] and j["text"]
        assert j["hostedUrl"].startswith(f"https://jobs.lever.co/{slug}/")
        assert j["applyUrl"].endswith("/apply")
        created = datetime.fromtimestamp(j["createdAt"] / 1000, UTC)  # epoch milliseconds
        assert created.year >= 2005
        assert "allLocations" in j["categories"]
        assert j["workplaceType"] in {"onsite", "hybrid", "remote", "unspecified"}


@pytest.mark.parametrize("slug", RECORDED["ashby"])
def test_ashby_job_board(slug):
    data = load(f"ashby/{slug}.json")
    assert "apiVersion" in data
    for j in data["jobs"]:
        assert j["id"] and j["title"]
        assert j["jobUrl"].startswith(f"https://jobs.ashbyhq.com/{slug}/")
        iso(j["publishedAt"])
        assert j["employmentType"] in {"FullTime", "PartTime", "Intern", "Contract", "Temporary"}
        assert j["workplaceType"] in {"OnSite", "Hybrid", "Remote", None}
        assert isinstance(j["isListed"], bool)
        assert "compensation" in j  # present because we pass includeCompensation=true


def test_internships_are_covered():
    """Each ATS fixture set has an internship, for classification tests."""
    assert any("Intern" in j["text"] for j in load("lever/palantir.json"))
    assert any("Intern" in j["title"] for j in load("greenhouse/stripe.content.json")["jobs"])
    assert any("Intern" in j["title"] for j in load("ashby/ramp.json")["jobs"])


def test_ashby_employment_type_is_not_trusted_for_interns():
    """Quirk: Ramp lists 'Risk Strategy Intern' as FullTime. Classify from the title too."""
    jobs = {j["title"]: j for j in load("ashby/ramp.json")["jobs"]}
    assert jobs["Risk Strategy Intern"]["employmentType"] == "FullTime"


@pytest.mark.parametrize("ats", ["greenhouse", "lever", "ashby"])
def test_unknown_slug_is_404(ats):
    assert load(f"{ats}/_not_found.json")["status"] == 404


def test_lever_empty_board_is_200_with_empty_list():
    case = load("lever/_empty.json")
    assert case["status"] == 200 and json.loads(case["body"]) == []


WORKABLE = ["seekho", "sakana-ai"]
RECRUITEE = ["bunq", "channable", "lenskartcareers"]


@pytest.mark.parametrize("slug", WORKABLE)
def test_workable_widget(slug):
    data = load(f"workable/{slug}.json")
    assert {"name", "jobs"} <= set(data)
    for j in data["jobs"]:
        assert j["shortcode"] and j["title"]
        assert j["url"].startswith("https://apply.workable.com/j/")
        datetime.strptime(j["published_on"], "%Y-%m-%d")  # a bare date, no time
        assert isinstance(j["telecommuting"], bool)
        assert isinstance(j["locations"], list) and "description" in j  # with details=true


@pytest.mark.parametrize("slug", RECRUITEE)
def test_recruitee_offers(slug):
    data = load(f"recruitee/{slug}.json")
    assert set(data) == {"offers"}
    for o in data["offers"]:
        assert isinstance(o["id"], int) and o["title"] and o["status"] == "published"
        datetime.strptime(o["published_at"], "%Y-%m-%d %H:%M:%S UTC")
        assert o["careers_url"].startswith("https://")
        assert {"remote", "hybrid", "on_site", "locations", "salary"} <= set(o)
        assert "employment_type_code" in o and "description" in o
