from datetime import UTC, datetime, timedelta, timezone

import pytest
from pydantic import ValidationError

from pipeline.models import ALL_MODELS, Company, Job, make_job_id

NOW = datetime(2026, 12, 21, 12, 0, tzinfo=UTC)


def job(**overrides):
    data = {
        "id": make_job_id("greenhouse", "stripe", 123),
        "company_id": "stripe.com",
        "title": "Software Engineer, New Grad",
        "apply_url": "https://stripe.com/jobs/listing/123",
        "first_seen_at": NOW,
        "last_seen_at": NOW,
        "source": "greenhouse",
    }
    data.update(overrides)
    return Job(**data)


def test_job_minimal_defaults():
    j = job()
    assert j.id == "greenhouse:stripe:123"
    assert j.type == "unknown" and j.remote == "unknown"
    assert j.locations == [] and not j.verified


def test_job_datetimes_become_utc():
    ist = timezone(timedelta(hours=5, minutes=30))
    j = job(posted_at=datetime(2026, 12, 21, 17, 30, tzinfo=ist))
    assert j.posted_at == datetime(2026, 12, 21, 12, 0, tzinfo=UTC)
    assert j.posted_at.utcoffset() == timedelta(0)


def test_job_rejects_naive_datetime():
    with pytest.raises(ValidationError):
        job(first_seen_at=datetime(2026, 12, 21, 12, 0))


@pytest.mark.parametrize("bad", ["123", "greenhouse:123", "greenhouse::123"])
def test_job_rejects_bad_id(bad):
    with pytest.raises(ValidationError):
        job(id=bad)


def test_job_rejects_unknown_field():
    with pytest.raises(ValidationError):
        job(postedAt=NOW)


def test_company_id_is_normalized_domain():
    c = Company(id="WWW.Stripe.com", name="Stripe", ats="greenhouse", ats_slug="stripe")
    assert c.id == "stripe.com"


@pytest.mark.parametrize("bad", ["stripe", "https://stripe.com", "stripe .com", ""])
def test_company_rejects_non_domain_id(bad):
    with pytest.raises(ValidationError):
        Company(id=bad, name="X")


def test_json_round_trip():
    j = job(posted_at=NOW, salary={"min": 1, "max": 2, "currency": "USD"})
    assert Job.model_validate_json(j.model_dump_json()) == j


def test_every_model_has_a_schema():
    for model in ALL_MODELS.values():
        assert model.model_json_schema()["type"] == "object"
