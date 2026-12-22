from pathlib import Path

import pytest

from pipeline.profile import as_list, load_profile, parse_pay

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.parametrize(
    ("value", "inr"),
    [
        ("7 LPA", 700_000),
        ("INR 7 LPA", 700_000),
        ("₹10L", 1_000_000),
        (7, 700_000),
        (800000, 800_000),
        ("$90k", 90_000 * 88),
        ({"amount": 800000, "currency": "INR", "interval": "year"}, 800_000),
        ({"amount": 50000, "currency": "INR", "interval": "month"}, 600_000),
        ("1.2 cr", 12_000_000),
    ],
)
def test_parse_pay(value, inr):
    assert parse_pay(value).inr_year == pytest.approx(inr)


def test_parse_pay_empty():
    assert parse_pay(None) is None
    assert parse_pay("") is None
    assert parse_pay("competitive") is None


def test_as_list_is_forgiving():
    assert as_list(None) == []
    assert as_list("Hyderabad") == ["Hyderabad"]
    assert as_list([{"name": "Python", "level": 3}, " ", "SQL"]) == ["Python", "SQL"]


def test_example_profile_has_every_field():
    profile, notes = load_profile(ROOT / "profile.example" / "profile.yaml")
    assert notes == []
    assert profile.name and profile.grad_year and profile.home_city
    assert profile.locations.preferred and profile.relocate_pay
    assert profile.remote.prefer and profile.remote.accept and profile.remote.reject
    r = profile.roles
    assert r.primary and r.also_fine and r.only_if_fresher_friendly
    assert profile.types_wanted and profile.skills
    d = profile.dealbreakers
    assert d.company_type and d.role_keywords and d.experience_required_for
    c = profile.company_preferences
    assert c.product_only and c.stage_preference and c.funding_signal and c.push_down
    assert c.best_fit_domains and c.skip_as_hidden
    assert profile.floor and profile.great and profile.great.inr_year > profile.floor.inr_year
    assert profile.experience is not None and profile.links and profile.incubators_to_track
    assert profile.watchlist[0]["careers_url"]


def test_unknown_keys_are_reported(tmp_path):
    f = tmp_path / "p.yaml"
    f.write_text("name: A\nfavourite_colour: blue\nskills: Python\n")
    profile, notes = load_profile(f)
    assert profile.skills == ["Python"]
    assert notes == ["ignored unknown field `favourite_colour`"]


def test_missing_and_bad_files(tmp_path):
    assert load_profile(tmp_path / "none.yaml") == (None, [])
    bad = tmp_path / "bad.yaml"
    bad.write_text("- just\n- a list\n")
    profile, notes = load_profile(bad)
    assert profile is None and notes
