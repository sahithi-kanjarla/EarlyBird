import json
from datetime import UTC, datetime

from pipeline import company_facts as cf
from pipeline.models import Company, Job

NOW = datetime(2026, 12, 21, 14, 0, tzinfo=UTC)
ACME = Company(id="acme.com", name="Acme Labs Pvt Ltd", ats="ashby", ats_slug="acme")
STARTUP = {
    "id": "acme.com",
    "one_liner": "Voice agents for clinics",
    "team_size": 8,
    "rounds": [
        {
            "round": "pre_seed",
            "amount_text": "$1.5M",
            "investors": ["Example Capital"],
            "announced_at": "2026-11-03T00:00:00Z",
            "verification": "unconfirmed",
            "sources": [{"kind": "news", "publisher": "Entrackr", "url": "https://n.test/1"}],
        }
    ],
    "sources": [{"kind": "portfolio", "publisher": "Accel Atoms", "url": "https://a.test"}],
}


def job(i, place):
    return Job(
        id=f"ashby:acme:{i}",
        company_id="acme.com",
        title="Engineer",
        locations=[place],
        apply_url="https://jobs.ashbyhq.com/acme/1",
        first_seen_at=NOW,
        last_seen_at=NOW,
        source="ashby",
    )


def test_facts_from_the_startups_list_name_their_source():
    got = cf.facts(ACME, STARTUP, [], [job(1, "Bangalore, India"), job(2, "Remote - India")])
    assert got["about"] == {
        "text": "Voice agents for clinics",
        "from": "Accel Atoms",
        "url": "https://a.test",
    }
    assert got["funding"]["text"] == "Pre seed of $1.5M in Nov 2026" and got["funding"]["unsure"]
    assert got["investors"] == ["Example Capital", "Accel Atoms"]
    assert got["team"]["text"] == "8 people"
    assert got["hires"] == {"open": 2, "india": 2, "places": [["Bengaluru", 1], ["Remote", 1]]}


def test_facts_from_the_companys_own_posts_are_its_own_words():
    boiler = (
        "Acme Labs is the platform clinics use to answer calls. We are a team of 120 people. "
        "Backed by Accel and Blume, we have raised $31.8M to date.\n"
    )
    posts = [boiler + "Join a team of 6 engineers.", boiler + "Acme Labs is hiring a lead."]
    got = cf.facts(ACME, None, posts, [])
    assert got["about"]["text"] == "Acme Labs is the platform clinics use to answer calls."
    assert got["about"]["from"] == cf.OWN_POSTS
    assert got["funding"]["text"].endswith("we have raised $31.8M to date.")
    assert got["team"]["text"] == "About 120 people"


def test_nothing_is_made_up():
    posts = [
        "Salary: $90k to $120k, backed by great benefits.",
        "You will join a team of 6 people. Acme Labs is an equal opportunity employer.",
    ]
    assert set(cf.facts(ACME, None, posts, [])) == {"hires"}
    head = ["About us\n\nWe help clinics answer every call, day and night. More text."]
    assert cf.facts(ACME, None, head, [])["about"]["text"].startswith("We help clinics")


def test_the_feed_carries_the_facts(tmp_path):
    from pipeline.jobs import write_feed

    (tmp_path / "startups.json").write_text(json.dumps({"startups": [STARTUP]}))
    write_feed(tmp_path / "jobs.json", [job(1, "Pune, India")], {"acme.com": ACME}, NOW)
    row = json.loads((tmp_path / "jobs.json").read_text())["companies"]["acme.com"]
    assert row["team_size"] == 8 and row["facts"]["about"]["from"] == "Accel Atoms"
