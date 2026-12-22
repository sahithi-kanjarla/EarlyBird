"""Every startups source against a response recorded from the live site on 2026-12-22
(trimmed; founder and officer names replaced with fictional ones)."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx

from pipeline.http import PoliteClient
from pipeline.models import Company
from pipeline.startups import hidden, merge
from pipeline.startups import run as srun
from pipeline.startups.model import Mention, Source
from pipeline.startups.rss import parse_feed
from pipeline.startups.sources import discovery, news, portfolios, producthunt, sec, vc_lists

FIX = Path(__file__).parent / "fixtures" / "startups"
NOW = datetime(2026, 12, 22, 6, tzinfo=UTC)


def read(name: str) -> str:
    return (FIX / name).read_text(encoding="utf-8")


def test_inc42_feed():
    ms = news.mentions_from_items(parse_feed(read("inc42.xml")), "Inc42", NOW)
    by = {m.name: m for m in ms}
    assert "House Of Brands Kharesiya" in by and "Yu Foods" in by
    k = by["House Of Brands Kharesiya"]
    assert k.amount_text == "₹20 Cr" and k.investors == ["FAAD", "Nandan Capital"]
    assert k.source.publisher == "Inc42" and k.source.url.startswith("https://inc42.com/")
    assert not any("PhysicsWallah" in m.name for m in ms)  # a stake purchase, not a raise


def test_entrackr_feed():
    ms = news.mentions_from_items(parse_feed(read("entrackr.xml")), "Entrackr", NOW)
    by = {m.name: m for m in ms}
    assert by["WealthQ"].round == "seed" and by["WealthQ"].investors == ["Chiratae Ventures"]
    assert by["Sugar.fit"].round == "series_b" and by["Sugar.fit"].amount_usd == 17e6
    assert by["Zoomedo"].round == "pre_seed"
    assert "Blume Ventures" not in by  # a VC closing a fund


def test_old_news_is_dropped():
    later = datetime(2027, 3, 1, tzinfo=UTC)
    assert news.mentions_from_items(parse_feed(read("entrackr.xml")), "Entrackr", later) == []


def test_producthunt_feed():
    ms = producthunt.mentions_from_items(parse_feed(read("producthunt.xml")))
    assert len(ms) == 3
    assert ms[0].source.kind == "producthunt" and ms[0].one_liner
    assert ms[0].source.url.startswith("https://www.producthunt.com/products/")


def test_yc_batches_and_companies():
    batches = portfolios.yc_batches(json.loads(read("yc_meta.json")))
    assert batches and all(
        api.startswith("https://yc-oss.github.io/api/batches/") for _, api in batches
    )
    ms = portfolios.yc_mentions(json.loads(read("yc_batch.json")), NOW)
    assert len(ms) == 2  # the acquired company is left out
    m = ms[0]
    assert m.batch == "YC W25" and m.domain and m.team_size and m.source.publisher == "Y Combinator"
    assert m.source.date is None  # a directory entry has no date of its own
    assert portfolios.yc_short("Spring 2026") == "YC X26"


def test_antler_india_recent_only():
    ms = portfolios.antler_mentions(read("antler.html"), NOW, since_year=2025)
    assert len(ms) == 2
    assert all(m.batch == "Antler India 2026" and m.location == "India" for m in ms)
    assert all(m.domain and m.one_liner for m in ms)


def test_entrepreneurs_first():
    ms = portfolios.ef_mentions(read("ef.html"), NOW, since_year=2025)
    assert [m.name for m in ms] == ["Cofibrant"]
    assert [f.name for f in ms[0].founders] == ["Asha Rao", "Ben Ortiz"]
    assert ms[0].founders[0].url == "https://www.linkedin.com/in/example-asha"


def test_google_for_startups_india():
    ms = portfolios.google_mentions(read("google_india.html"), NOW)
    assert [m.name for m in ms] == ["Wysa", "BrainSightAI"]
    assert ms[0].domain == "wysa.io" and "Bengaluru" in ms[0].location and ms[0].one_liner


def test_accel_atoms():
    ms = portfolios.atoms_mentions(read("atoms.html"), NOW, since_year=2025)
    assert len(ms) == 1 and ms[0].batch == "Accel Atoms 2026" and ms[0].domain
    assert [f.name for f in ms[0].founders] == ["Gita Paul", "Hugo Lima", "Asha Rao"]


def test_peak_xv_surge_names_without_stealth():
    ms = portfolios.surge_mentions(read("surge.html"), NOW)
    names = [m.name for m in ms]
    assert "Tazapay" in names and "Stealth" not in names
    assert len(names) == len(set(names))


def test_sec_search_keeps_operating_companies():
    found = sec.filings(json.loads(read("sec_search.json")))
    names = [f["name"] for f in found]
    assert "Plutos Savings, Inc." in names
    assert not any("LLC" in n for n in names)  # funds, SPVs and amendments are skipped
    assert all(f["cik"].isdigit() and f["adsh"] for f in found)


def test_sec_form_d_document():
    doc = sec.parse_doc(read("sec_form_d.xml"))
    assert doc["year"] == 2026 and doc["amount_sold"] == 175000
    assert doc["officers"] == ["Asha Rao", "Ben Ortiz"]  # the third is a director only
    f = {"name": "Plutos Savings, Inc.", "cik": "2171290", "adsh": "0002171290-26-000001",
         "location": "Coronado, CA", "date": "2026-12-21"}  # fmt: skip
    m = sec.mention(f, doc, NOW)
    assert m.name == "Plutos Savings" and m.amount_usd == 175000 and m.source.kind == "sec"
    assert m.source.url == "https://www.sec.gov/Archives/edgar/data/2171290/000217129026000001/"


def test_sec_needs_a_contact():
    out, problems = sec.fetch(None, NOW, contact="")  # type: ignore[arg-type]
    assert out == [] and "JOBSCOOP_CONTACT" in problems[0]


def test_discovery_skips_bulk_seed():
    seed = datetime(2026, 12, 1, tzinfo=UTC)
    fresh = datetime(2026, 12, 20, tzinfo=UTC)
    bulk = [Company(id=f"c{i}.com", name=f"C{i}", ats="lever", ats_slug=f"c{i}",
                    first_seen_at=seed) for i in range(5)]  # fmt: skip
    new = Company(id="new.ai", name="New", ats="ashby", ats_slug="new", first_seen_at=fresh)
    ms = discovery.mentions([*bulk, new], NOW, bulk=3)
    assert [m.domain for m in ms] == ["new.ai"] and ms[0].tags == ["New job board this week"]


def _client(routes: dict[str, str]) -> PoliteClient:
    def handler(req: httpx.Request) -> httpx.Response:
        url = str(req.url)
        if url.endswith("/robots.txt"):
            return httpx.Response(404)
        for prefix, name in routes.items():
            if url.startswith(prefix):
                return httpx.Response(200, text=read(name))
        return httpx.Response(404)

    return PoliteClient(
        "JobScoop/test", transport=httpx.MockTransport(handler), sleep=lambda s: None
    )


def test_yc_keeps_new_batches_hiring_companies_and_india():
    def row(name, batch, hiring=False, regions=()):
        return {"name": name, "batch": batch, "isHiring": hiring, "regions": list(regions)}

    rows = [
        row("New", "Fall 2026"),
        row("Old", "Winter 2012"),
        row("Hiring", "Winter 2012", hiring=True),
        row("Indian", "Winter 2015", regions=["India"]),
    ]
    kept = portfolios.yc_wanted(rows, {"Fall 2026"})
    assert [r["name"] for r in kept] == ["New", "Hiring", "Indian"]
    # A long list read for the first time must not pass for hundreds of new startups.
    names = {m.name: m.source.publisher for m in portfolios.yc_mentions(kept, NOW, {"Fall 2026"})}
    assert names["New"] == "Y Combinator" and names["Hiring"] == "Y Combinator, earlier batches"


def test_end_to_end_offline(tmp_path):
    """All sources through the real fetch code, merged, linked, scored and written."""
    routes = {
        "https://inc42.com/": "inc42.xml",
        "https://entrackr.com/": "entrackr.xml",
        "https://www.producthunt.com/": "producthunt.xml",
        portfolios.YC_META: "yc_meta.json",
        portfolios.YC_ALL: "yc_batch.json",
        portfolios.ANTLER: "antler.html",
        portfolios.EF: "ef.html",
        portfolios.GOOGLE_INDIA: "google_india.html",
        portfolios.ATOMS: "atoms.html",
        portfolios.SURGE: "surge.html",
    }
    wysa = Company(id="wysa.io", name="Wysa", ats="lever", ats_slug="wysa")
    with _client(routes) as client:
        mentions, problems = srun.collect(client, [wysa], NOW, contact="", llm=None)
    assert any("SEC EDGAR: skipped" in p for p in problems)
    assert any("YourStory" in p for p in problems)  # not recorded here: 404, reported, not fatal
    rules = hidden.HiddenRules(skip=frozenset({"wealthq"}))
    startups = srun.build(mentions, [wysa], NOW, rules, {"wysa.io": 4}, {"wysa.io": ["j1"]})
    by = {s.name: s for s in startups}
    assert by["Wysa"].board["url"] == "https://jobs.lever.co/wysa" and by["Wysa"].open_roles == 4
    assert by["Wysa"].job_ids == ["j1"] and by["Wysa"].verification == "verified"
    assert (
        by["WealthQ"].hidden is False
        and "on your never-hidden list" in by["WealthQ"].hidden_reasons
    )
    assert by["Zoomedo"].hidden and by["Zoomedo"].region == "india"
    assert any((s.batch or "").startswith("YC ") for s in startups)
    assert by["Sugar.fit"].hidden is False  # a Series B is not hidden
    assert not any(s.sources[0].kind == "producthunt" for s in startups)
    out = tmp_path / "startups.json"
    srun.write(out, startups, srun.Report(), NOW)
    data = json.loads(out.read_text(encoding="utf-8"))
    assert data["count"] == len(startups) and data["startups"][0]["hidden"]
    assert "@" not in out.read_text(encoding="utf-8").replace("@context", "")  # no emails


def _news(name, day, publisher="Entrackr", domain=None, amount=1e6):
    return Mention(
        name=name,
        domain=domain,
        round="seed",
        amount_usd=amount,
        amount_text="$1M",
        source=Source(kind="news", publisher=publisher, url=f"https://n.test/{name}", date=day),
    )


def _listed(name, publisher="Some VC"):
    domain = f"{name.lower()}.com"
    src = Source(kind="portfolio", publisher=publisher, url=f"https://vc.test/{name}")
    return Mention(name=name, domain=domain, source=src)


def _daily(out, now, mentions):
    """One daily run writing to `out`, as `python -m pipeline startups` does."""
    archive = srun.load_archive(out)
    startups = srun.build(mentions, [], now, hidden.HiddenRules(), archive=archive)
    report = srun.Report()
    report.mentions.update(m.source.publisher for m in mentions)
    srun.write(out, startups, report, now, archive.publishers)
    return {s.id: s for s in startups}


def test_every_startup_is_kept_with_its_first_date(tmp_path):
    out = tmp_path / "startups.json"
    day = timedelta(days=1)
    first = _daily(out, NOW, [_news("Foo", NOW), _listed("Alpha"), _listed("Beta")])
    assert not first["name:foo"].baseline  # fresh news is new even on the first read
    assert first["alpha.com"].baseline  # the whole list came at once

    # Next day: Foo has left the feed, the same list has one more company, and a list we
    # had never read brings two.
    later = [_listed("Alpha"), _listed("Beta"), _listed("Gamma"), _listed("Old1", "New VC")]
    second = _daily(out, NOW + day, later)
    assert set(second) == {"name:foo", "alpha.com", "beta.com", "gamma.com", "old1.com"}
    assert second["name:foo"].first_seen_at == NOW and second["name:foo"].rounds
    assert second["gamma.com"].first_seen_at == NOW + day and not second["gamma.com"].baseline
    assert second["old1.com"].baseline

    # Long after, everything is still there, and a website found later keeps the history.
    much_later = NOW + 200 * day
    third = _daily(out, much_later, [_news("Foo", much_later, "Inc42", "foo.in", 5e6)])
    assert len(third) == 5 and "name:foo" not in third
    assert third["foo.in"].first_seen_at == NOW and len(third["foo.in"].rounds) == 2
    assert third["foo.in"].total_raised_usd == 6e6
    # ... also when a later headline gives only the name again
    fourth = _daily(out, much_later + day, [_news("Foo", much_later + day)])
    assert len(fourth) == 5 and fourth["foo.in"].website == "https://foo.in"


def test_files_split_into_front_and_older_and_lose_nothing(tmp_path, monkeypatch):
    monkeypatch.setattr(srun, "FRONT_ROWS", 3)
    out = tmp_path / "startups.json"
    _daily(out, NOW, [_listed(f"Co{i}") for i in range(6)])
    front = json.loads(out.read_text(encoding="utf-8"))
    older = json.loads((tmp_path / "startups_older.json").read_text(encoding="utf-8"))
    assert (len(front["startups"]), len(older["startups"])) == (3, 3)
    assert front["count"] == 6 and front["older"] == 3
    assert len(srun.load_archive(out).startups) == 6


def test_files_from_before_the_archive_count_as_the_first_read(tmp_path):
    out = tmp_path / "startups.json"
    row = _daily(out, NOW, [_listed("Alpha")])["alpha.com"].model_dump(mode="json")
    del row["baseline"]
    data = {"sources": {"Some VC": 1}, "startups": [row]}
    out.write_text(json.dumps(data), encoding="utf-8")
    archive = srun.load_archive(out)
    assert archive.startups["alpha.com"].baseline and archive.publishers == {"Some VC"}


def test_investor_lists_with_websites():
    better = vc_lists.better_capital(read("better_capital.html"))
    assert [(m.name, m.domain) for m in better][:2] == [
        ("1Cell", "1cell.ai"),
        ("Accounti", "accounti.ai"),
    ]
    assert better[0].one_liner and better[0].source.publisher == "Better Capital"
    quotient = {m.name: m for m in vc_lists.india_quotient(read("india_quotient.html"))}
    assert quotient["Agrim"].domain == "agrim.app" and "agri" in quotient["Agrim"].one_liner
    assert len(vc_lists.nsrcel(read("nsrcel.html"))) == 2


def test_investor_list_with_a_page_per_company():
    """The company's own page is read once: not again when its website is known."""
    base = "https://www.together.fund/portfolio"
    asked = []

    def handler(req: httpx.Request) -> httpx.Response:
        asked.append(req.url.path)
        name = {"/portfolio": "together.html", "/portfolio/alteon": "together_company.html"}
        page = name.get(req.url.path)
        return httpx.Response(200, text=read(page)) if page else httpx.Response(404)

    src = next(s for s in vc_lists.LINKED if s.who == "Together Fund")
    with PoliteClient("t", transport=httpx.MockTransport(handler), sleep=lambda s: None) as c:
        found = vc_lists.linked(c, src, read("together.html"), lambda name: False)
        by = {m.name: m for m in found}
        assert by["Alteon"].domain == "alteonenergy.co" and "Aircraft" in by["Alteon"].one_liner
        assert by["Alteon"].source.url == f"{base}/alteon" and len(found) == 2
        asked.clear()
        again = vc_lists.linked(c, src, read("together.html"), lambda name: True)
        assert len(again) == 2 and asked == []


def test_a_website_is_claimed_only_when_its_name_fits():
    page = '<title>Foo | VC</title><a href="https://forbes.example.com/foo">press</a>'
    m = vc_lists.company_page("VC", "https://vc.test/portfolio/foo", page)
    assert m.name == "Foo" and m.domain is None


def test_portfolio_companies_of_unknown_size_are_not_hidden_finds():
    s = merge.build([_listed("Alpha")], [])[0]
    s.open_roles = 5
    s.tags = [hidden.PORTFOLIO]
    hidden.apply([s], NOW, hidden.HiddenRules())
    assert not s.hidden
    s.team_size = 8
    hidden.apply([s], NOW, hidden.HiddenRules())
    assert s.hidden


def test_the_same_raise_with_and_without_a_round_name_counts_once():
    named = _news("Foo", NOW, "Entrackr", amount=54e6)
    named.round = "series_c"
    vague = _news("Foo", NOW, "Inc42", amount=56e6)
    vague.round, vague.source.url = None, "https://inc42.test/foo"
    s = merge.build([vague, named], [])[0]
    assert len(s.rounds) == 1 and s.total_raised_usd == 54e6
    assert s.rounds[0].verification == "likely"  # two publishers


def test_india_quotient_names_the_company_after_its_website_when_the_id_is_stale():
    box = (
        '<div id="care24" class="com_box"><a href="https://www.giva.co/" class="link_logo x">'
        '</a><div class="com_desc"><div>Jewellery</div><div class="exited_txt w-dyn-bind-empty">'
    )
    assert [(m.name, m.domain) for m in vc_lists.india_quotient(box)] == [("Giva", "giva.co")]
