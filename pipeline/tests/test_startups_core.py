"""LLM client, RSS reader, headline extraction, merge and hidden score (offline)."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

import httpx

from pipeline.llm import LLM, Provider, parse_json
from pipeline.models import Company
from pipeline.startups import extract, hidden, merge
from pipeline.startups.model import Mention, Source
from pipeline.startups.rss import parse_date, parse_feed

NOW = datetime(2026, 12, 20, tzinfo=UTC)


# --- llm ---------------------------------------------------------------------------


def _llm(handler, tmp_path=None, providers=None):
    providers = providers or [Provider("https://llm.test/v1", "m", "k")]
    return LLM(providers, cache_dir=tmp_path, transport=httpx.MockTransport(handler))


def _answer(text: str) -> httpx.Response:
    return httpx.Response(200, json={"choices": [{"message": {"content": text}}]})


def test_parse_json_handles_fences_and_noise():
    assert parse_json('```json\n[{"a": 1}]\n```') == [{"a": 1}]
    assert parse_json('Sure! {"a": 2} hope that helps') == {"a": 2}
    assert parse_json("no json here") is None


def test_llm_sends_openai_shape_and_caches(tmp_path):
    seen = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        return _answer('[{"x": 1}]')

    llm = _llm(handler, tmp_path)
    assert llm.json("sys", "user") == [{"x": 1}]
    assert llm.json("sys", "user") == [{"x": 1}]  # cache hit
    assert llm.calls == 1
    req = seen[0]
    assert str(req.url) == "https://llm.test/v1/chat/completions"
    assert req.headers["authorization"] == "Bearer k"
    body = json.loads(req.content)
    assert body["model"] == "m" and body["temperature"] == 0
    assert [m["role"] for m in body["messages"]] == ["system", "user"]


def test_llm_falls_back_to_second_provider():
    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.host == "a.test":
            return httpx.Response(429)
        return _answer('{"ok": true}')

    llm = _llm(
        handler, providers=[Provider("https://a.test", "m"), Provider("https://b.test", "m")]
    )
    assert llm.json("s", "u") == {"ok": True}
    assert llm.calls == 2


def test_llm_disabled_without_provider():
    llm = LLM([Provider("", "")])
    assert not llm.enabled
    assert llm.json("s", "u") is None


# --- rss ---------------------------------------------------------------------------

RSS = """<?xml version="1.0"?><rss version="2.0"
 xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
<item><title>Foo raises $2M</title><link>https://n.test/foo</link>
<pubDate>Mon, 14 Dec 2026 10:00:00 +0530</pubDate>
<description><![CDATA[<p>Led by <b>Bar</b></p>]]></description>
<source url="https://pub.test">Pub</source></item></channel></rss>"""

ATOM = """<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Hello</title>
<link rel="alternate" href="https://a.test/1"/><updated>2026-12-01T00:00:00Z</updated>
<summary>Hi there</summary></entry></feed>"""


def test_parse_rss_and_atom():
    (item,) = parse_feed(RSS)
    assert item.title == "Foo raises $2M" and item.link == "https://n.test/foo"
    assert item.summary == "Led by Bar" and item.source == "Pub"
    assert item.published == datetime(2026, 12, 14, 4, 30, tzinfo=UTC)
    (entry,) = parse_feed(ATOM)
    assert entry.link == "https://a.test/1" and entry.published.year == 2026
    assert parse_feed("<not xml") == []


def test_parse_date_forms():
    assert parse_date("2026-12-01T00:00:00Z") == datetime(2026, 12, 1, tzinfo=UTC)
    assert parse_date("garbage") is None and parse_date(None) is None


# --- extract -----------------------------------------------------------------------


def test_from_title_common_shapes():
    f = extract.from_title("Foo Labs raises $2M seed round led by Bar Ventures")
    assert (f.name, f.round, f.amount_usd, f.investors) == (
        "Foo Labs",
        "seed",
        2e6,
        ["Bar Ventures"],
    )
    f = extract.from_title(
        "Exclusive: Bengaluru-based fintech startup Kitepay bags INR 25 Cr in Series A "
        "led by Accel and Blume"
    )
    assert f.name == "Kitepay" and f.round == "series_a" and f.location == "Bengaluru"
    assert f.amount_text == "INR 25 Cr" and f.amount_usd == round(25e7 / 88)
    assert f.investors == ["Accel", "Blume"] and f.what == "fintech startup"
    f = extract.from_title("AI startup Ledgerline secures funding", "Backed by Elevation Capital.")
    assert f.name == "Ledgerline" and f.investors == ["Elevation Capital"]


def test_from_title_rejects_non_funding():
    assert extract.from_title("Why founders burn out") is None
    assert extract.from_title("Foo raises prices") is None
    f = extract.from_title("Foo raises $5 from friends and others")
    assert (
        f is not None and f.amount_usd is None and f.investors == []
    )  # lower-case words are not names


def test_with_llm_keeps_only_names_in_the_headline():
    titles = ["Something odd about Zeta's new cheque", "Weird headline"]

    def handler(req: httpx.Request) -> httpx.Response:
        rows = [
            {"i": 0, "company": "Zeta", "round": "Seed", "amount": "$1.5M", "investors": ["X"]},
            {"i": 1, "company": "Invented Co", "round": None, "amount": None, "investors": []},
        ]
        return _answer(json.dumps(rows))

    out = extract.with_llm(_llm(handler), titles)
    assert list(out) == [0]
    assert out[0].name == "Zeta" and out[0].round == "seed" and out[0].amount_usd == 1.5e6
    assert extract.with_llm(None, titles) == {}


# --- merge -------------------------------------------------------------------------


def _m(name, kind="news", publisher="Inc42", url="u", **kw) -> Mention:
    date = kw.pop("date", NOW - timedelta(days=3))
    return Mention(
        name=name, source=Source(kind=kind, publisher=publisher, url=url, date=date), **kw
    )


def test_name_key_strips_legal_words():
    assert merge.name_key("Foo Technologies Pvt. Ltd.") == "foo"
    assert merge.slug("Ask Ai Inc") == "ask-ai"


def test_build_merges_by_domain_and_counts_publishers():
    ms = [
        _m("Kitepay", url="a", round="series_a", amount_usd=3e6, amount_text="INR 25 Cr"),
        _m("Kitepay", publisher="Entrackr", url="b", round="series_a", amount_usd=2.8e6),
        _m(
            "Kitepay",
            kind="portfolio",
            publisher="Antler India",
            url="c",
            domain="kitepay.in",
            one_liner="Payments for shops",
            batch="Antler India 2025",
        ),
        _m("Other Co", url="d"),
    ]
    out = {s.id: s for s in merge.build(ms, [])}
    assert set(out) == {"kitepay.in", "name:other"}
    s = out["kitepay.in"]
    assert s.website == "https://kitepay.in" and s.region == "india"
    assert s.coverage == 2 and s.verification == "verified"
    assert len(s.rounds) == 1 and s.rounds[0].verification == "likely"
    assert s.total_raised_usd == 3e6 and s.stage == "series_a"
    assert s.one_liner == "Payments for shops"
    assert out["name:other"].verification == "unconfirmed"


def test_build_uses_known_company_by_domain():
    c = Company(id="foo.ai", name="Foo AI Inc", team_size=8, location="Pune")
    (s,) = merge.build([_m("Foo AI", publisher="TechCrunch", domain="foo.ai")], [c])
    assert s.id == "foo.ai" and s.team_size == 8 and s.region == "india"


def test_region_rules():
    src = [Source(kind="sec", publisher="SEC EDGAR", url="x")]
    assert merge.region_of("Austin, TX", [], []) == "us"
    assert merge.region_of("", src, []) == "us"
    assert merge.region_of("London", [], []) == "europe"
    assert merge.region_of("", [], []) == "unknown"


# --- hidden ------------------------------------------------------------------------


def test_hidden_small_quiet_startup_is_hidden():
    (s,) = merge.build([_m("Tinyco", round="seed", amount_usd=1e6, team_size=6)], [])
    hidden.apply([s], NOW, hidden.HiddenRules())
    assert s.hidden and s.hidden_score >= 80
    assert "raised $1.0M in total" in s.hidden_reasons and "team of 6" in s.hidden_reasons


def test_hidden_pushes_down_big_famous_and_skipped():
    big = merge.build([_m("Bigco", round="series_c", amount_usd=80e6)], [])[0]
    fam = merge.build([_m("Zepto", round="seed", amount_usd=1e6)], [])[0]
    skip = merge.build([_m("Quietco", round="seed", amount_usd=1e6)], [])[0]
    rules = hidden.HiddenRules(skip=frozenset({"quietco"}))
    hidden.apply([big, fam, skip], NOW, rules)
    assert not big.hidden and big.hidden_score < 40
    assert fam.famous and not fam.hidden
    assert not skip.hidden and "on your never-hidden list" in skip.hidden_reasons


def test_busy_yc_company_is_not_hidden():
    (s,) = merge.build([_m("Yc One", kind="portfolio", publisher="Y Combinator", batch="W25")], [])
    s.open_roles = 30
    s.coverage = 3
    hidden.apply([s], NOW - timedelta(days=200), hidden.HiddenRules())
    assert not s.hidden and "30 open roles: widely seen" in s.hidden_reasons


def test_from_title_live_shapes():
    assert extract.from_title("Blume Ventures closes fifth fund at $260 Mn") is None
    assert extract.from_title("T. Rowe Price raises $880M for late-stage startups") is None
    stake = "PhysicsWallah Picks Up 30% Stake In College Vidya For ₹60 Cr"
    assert extract.from_title(stake) is None
    f = extract.from_title("{Funding Alert} EV Startup Plush Miles Secures Seed Funding")
    assert f.name == "Plush Miles" and f.round == "seed"
    f = extract.from_title("India's Unmannd raises $5.17M seed at 6X valuation jump")
    assert f.name == "Unmannd" and f.location == "India" and f.amount_usd == 5.17e6
    t = extract.strip_publisher("Plutas.ai Raises $1.36M in Seed Funding - FinSMEs", "FinSMEs")
    assert t == "Plutas.ai Raises $1.36M in Seed Funding"


def test_older_yc_companies_abroad_are_not_hidden_finds():
    def one(batch, location):
        m = _m("Yc Two", kind="portfolio", publisher="Y Combinator", batch=batch, date=None)
        m = m.model_copy(update={"location": location, "team_size": 4, "tags": ["Hiring"]})
        (s,) = merge.build([m], [])
        hidden.apply([s], NOW, hidden.HiddenRules())
        return s.hidden

    this_year = f"YC W{NOW:%y}"
    assert one(this_year, "San Francisco, CA, USA")
    assert not one("YC W22", "San Francisco, CA, USA")
    assert one("YC W22", "Bengaluru, KA, India")


def test_headlines_with_lower_case_investors_and_the_verb_to_fund():
    f = extract.from_title("SkillCo raises $5M from upGrad, a16z")
    assert f.name == "SkillCo" and f.investors == ["upGrad", "a16z"]
    f = extract.from_title("Acme raises $3M to fund growth")
    assert f.name == "Acme" and f.amount_usd == 3e6
    assert extract.from_title("Acme Ventures raises $50M fund for Indian startups") is None
    assert extract.from_title("Foo launches $20M fund to back founders") is None


def test_names_and_investors_in_real_headlines():
    """Shapes seen in Indian Startup News, YourStory and Entrackr on 2026-12-22."""
    cases = {
        "YC-backed Kara raises $8.2 million to cool AI chips": "Kara",
        "Y Combinator backed Kara raises $8.2M in seed funding": "Kara",
        "Profitable insurance broker Probus raises Rs 65 crore to expand": "Probus",
        "After 1 lakh EV chargers in 18 months, Dynolt raises $5 million": "Dynolt",
        "Space World Group's Constl lands $60 million equity cheque from 360 ONE Asset": "Constl",
        "[Update] Exclusive: Traya Raises ₹500 Cr From Verlinvest": "Traya",
        "upGrad invests Rs 38 Cr in AI healthcare startup Lymph Labs": "Lymph Labs",
        "L Catterton leads Rs 330 Cr Series C round in supply chain startup Prozo": "Prozo",
        "AI startup humanizetech.ai raises Rs 25 crore": "humanizetech.ai",
    }
    for title, name in cases.items():
        assert extract.from_title(title).name == name, title
    f = extract.from_title("A91 Partners invests Rs 250 Cr in Bergner India")
    assert f.investors == ["A91 Partners"] and f.name == "Bergner India"
    f = extract.from_title("Foo raises $45 million from RMB Capitalworks, plans to grow")
    assert f.investors == ["RMB Capitalworks"]
    assert extract.from_title("Google invests heavily in AI") is None
