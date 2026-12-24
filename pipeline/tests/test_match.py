import json
from datetime import datetime
from pathlib import Path

import pytest

from pipeline.match import match, rank, role_keys, title_keys
from pipeline.profile import Profile
from pipeline.rules import load_rules

CASES = json.loads((Path(__file__).parent / "fixtures" / "match_cases.json").read_text())
PROFILE = Profile.model_validate(CASES["profile"])
NOW = datetime.fromisoformat(CASES["now"])


@pytest.mark.parametrize("case", CASES["cases"], ids=lambda c: c["name"])
def test_shared_cases(case):
    m = match(case["job"], case["company"], PROFILE, NOW)
    assert m.ok is case["ok"], m
    if "why_not_starts" in case:
        assert (m.why_not or "").startswith(case["why_not_starts"]), m.why_not
    for r in case.get("reasons_include", []):
        assert r in m.reasons, m.reasons
    for g in case.get("gaps_include", []):
        assert g in m.gaps, m.gaps
    assert m.score >= case.get("min_score", 0), m
    assert m.score <= case.get("max_score", 100), m


def test_title_keys_exclusive_roles():
    rules = load_rules()
    assert title_keys("Product Manager, AI", rules) == ["product_manager"]
    assert "backend" in title_keys("Software Engineer, Backend (Growth team)", rules)
    assert "gtm" not in title_keys("Software Engineer, Growth", rules)
    assert title_keys("Growth Marketing Manager", rules) == ["gtm"]


def test_founders_office_however_it_is_written():
    rules = load_rules()
    for role in ("Founder's Office", "Founder\u2019s Office", "Founders Office", "CEO's Office"):
        assert role_keys(role, rules) == ["founders_office"], role
        assert title_keys(f"{role} Associate", rules) == ["founders_office"], role
    assert "founders_office" not in title_keys("Founding Engineer", rules)


def test_rank_puts_kept_jobs_first():
    feed = {
        "companies": {c["job"]["company_id"]: c["company"] for c in CASES["cases"]},
        "jobs": [c["job"] for c in CASES["cases"]],
    }
    ranked = rank(feed, PROFILE, NOW)
    oks = [m.ok for _, m in ranked]
    assert oks == sorted(oks, reverse=True)
    kept = [m.score for _, m in ranked if m.ok]
    assert kept == sorted(kept, reverse=True)


def test_startup_facts_fill_only_what_is_missing():
    from pipeline.match import add_startup_facts

    companies = {"a.com": {"name": "A"}, "b.com": {"name": "B", "stage": "Growth"}}
    startups = [
        {"id": "a.com", "stage": "seed", "team_size": 9},
        {"id": "b.com", "stage": "seed"},
        {"id": "c.com", "stage": "seed"},
    ]
    add_startup_facts(companies, startups)
    assert companies == {
        "a.com": {"name": "A", "stage": "seed", "team_size": 9},
        "b.com": {"name": "B", "stage": "Growth"},
    }
