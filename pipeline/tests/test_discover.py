import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest

from pipeline import discover as d
from pipeline.companies import load_companies, save_companies
from pipeline.fetchers.base import BoardResult
from pipeline.http import PoliteClient
from pipeline.models import Company, Job

NOW = datetime(2026, 12, 21, 14, 0, tzinfo=UTC)


def ashby_job(i: int, text: str) -> dict:
    return {
        "id": f"job-{i}",
        "title": "Software Engineer",
        "jobUrl": f"https://jobs.ashbyhq.com/x/job-{i}",
        "location": "Remote",
        "publishedAt": "2026-12-20T10:00:00Z",
        "descriptionPlain": text,
    }


BOARDS = {
    "pizzaco": [ashby_job(6, "Nothing about our site.")],
    "slicey": [ashby_job(7, "Nothing.")],
    "lenskartcareers": [ashby_job(8, "Nothing.")],
    "linkedco": [ashby_job(1, "Build things.")],
    "mentionco": [ashby_job(2, "Learn more at https://www.mentionco.com/about")],
    "exactco": [ashby_job(3, "No links here.")],
    "otherco": [ashby_job(4, "Read about us at https://bigpizza.com")],
    "silentco": [ashby_job(5, "Nothing.")],
    "emptyco": [],
    # no website anywhere, jobs in India: kept as "not verified yet" unless already listed
    "punecareers": [{**ashby_job(9, "Nothing."), "location": "Pune, India"}],
    "listedco-jobs": [{**ashby_job(10, "Nothing."), "location": "Bengaluru"}],
}
SITES = {
    # Guesses: pizzaco.com is a different company that links some other board; pizzaco.io
    # is the real site. slicey.com exists but never links the board.
    "pizzaco.com": '<a href="https://jobs.ashbyhq.com/bigpizza">Jobs</a>',
    "pizzaco.io": '<a href="https://jobs.ashbyhq.com/PizzaCo">Careers</a>',
    "slicey.com": "<p>Order pizza</p>",
    "lenskart.com": '<a href="/careers">Careers</a>',
    "linkedco.com": '<a href="https://jobs.ashbyhq.com/linkedco">Jobs</a>',
    "founder.com": '<a href="https://jobs.ashbyhq.com/linkedco">Jobs</a>',
}


VISITS: dict[str, int] = {}


def handler(req: httpx.Request) -> httpx.Response:
    host, path = req.url.host, req.url.path
    if path == "/robots.txt":
        return httpx.Response(404)
    if host == "api.ashbyhq.com":
        slug = path.rsplit("/", 1)[1]
        if slug in BOARDS:
            return httpx.Response(200, json={"jobs": BOARDS[slug]})
        return httpx.Response(404, text="Not Found")
    VISITS[host] = VISITS.get(host, 0) + 1
    if host in SITES and path == "/":
        return httpx.Response(200, text=SITES[host])
    if host == "lenskart.com" and path == "/careers":
        return httpx.Response(200, text='<a href="https://jobs.ashbyhq.com/lenskartcareers">x</a>')
    return httpx.Response(404)


def client() -> PoliteClient:
    return PoliteClient("t", transport=httpx.MockTransport(handler), sleep=lambda s: None)


def lead(slug, website=None, ats="ashby", name=None, sources=("test",)):
    return d.Lead(ats, slug, name=name, website=website, sources=list(sources))


def test_check_decides_each_kind_of_lead(tmp_path):
    leads_path, companies_path = tmp_path / "leads.json.gz", tmp_path / "companies.yaml"
    save_companies([], companies_path)
    leads: dict[str, d.Lead] = {}
    d.add_leads(
        leads,
        [
            lead("linkedco", "https://linkedco.com"),  # site links to board -> verified
            lead("mentionco"),  # website inferred from the job post -> not verified yet
            lead("exactco", "https://exactco.com"),  # source website, exact name -> not verified
            lead("otherco"),  # job post names an unrelated site -> no website
            lead("silentco", "https://silent-company.com"),  # names differ -> no proof
            lead("emptyco", "https://emptyco.com"),
            lead("missingco"),
            lead("founder.com", "https://founder.com", ats="site", name="Founder"),
        ],
        NOW,
    )
    d.save_leads(leads, leads_path)
    with client() as c:
        report = d.run_check(c, leads_path, companies_path, NOW, limit=50, workers=2)
    status = {k.split(":", 1)[1]: v.status for k, v in d.load_leads(leads_path).items()}
    assert status == {
        "linkedco": "added",
        "mentionco": "added",
        "exactco": "added",
        "otherco": "no_website",
        "silentco": "no_proof",
        "emptyco": "empty",
        "missingco": "gone",
        "founder.com": "no_proof",  # it links LinkedCo's board, not its own
    }
    saved = {c.id: c for c in load_companies(companies_path)}
    assert saved["linkedco.com"].ats_linked
    assert not saved["mentionco.com"].ats_linked and not saved["exactco.com"].ats_linked
    assert report.verified == 1 and report.unverified == 2


def test_known_boards_are_skipped_and_rechecks_wait(tmp_path):
    leads_path, companies_path = tmp_path / "leads.json.gz", tmp_path / "companies.yaml"
    save_companies(
        [Company(id="linkedco.com", name="L", ats="ashby", ats_slug="LinkedCo")], companies_path
    )
    leads = {}
    d.add_leads(leads, [lead("linkedco")], NOW)
    d.save_leads(leads, leads_path)
    with client() as c:
        report = d.run_check(c, leads_path, companies_path, NOW)
    assert report.checked == 0
    assert d.load_leads(leads_path)["ashby:linkedco"].status == "known"

    empty = lead("emptyco", "https://emptyco.com")
    empty.status, empty.checked_at = "empty", (NOW - timedelta(days=3)).isoformat()
    assert not d.due(empty, NOW) and d.due(empty, NOW + timedelta(days=12))


def test_add_leads_merges_sources_and_fills_website():
    leads = {}
    assert d.add_leads(leads, [lead("acme", sources=["commoncrawl:x"])], NOW) == 1
    leads["ashby:acme"].status = "no_website"
    assert d.add_leads(leads, [lead("Acme", "https://acme.com", sources=["hn:dec"])], NOW) == 0
    merged = leads["ashby:acme"]
    assert merged.sources == ["commoncrawl:x", "hn:dec"]
    assert merged.website == "https://acme.com" and merged.status == "pending"


def test_slug_and_domain_helpers():
    assert d._cc_slug("com,ashbyhq,jobs)/acme/123", "com,ashbyhq,jobs)/", "path") == "acme"
    assert d._cc_slug("com,ashbyhq,jobs)/robots.txt", "com,ashbyhq,jobs)/", "path") is None
    keka = "host:/careers"
    assert d._cc_slug("com,keka,acme)/careers/jobdetails/9", "com,keka,", keka) == "acme"
    assert d._cc_slug("com,keka,acme)/hrms", "com,keka,", keka) is None
    assert d._cc_slug("com,keka,acme)/hrms", "com,keka,", "host:/") == "acme"
    assert d._cc_slug("com,keka,cdn)/careers/x", "com,keka,", keka) is None
    assert d._cc_slug("com,recruitee,bunq)/o/branch-manager", "com,recruitee,", "host:/") == "bunq"
    assert d._cc_slug("com,recruitee,www)/", "com,recruitee,", "host:/") is None
    wk = "com,workable,apply)/"
    assert d._cc_slug("com,workable,apply)/seekho/j/7b13e288cd", wk, "path") == "seekho"
    assert d._cc_slug("com,workable,apply)/j/7b13e288cd", wk, "path") is None
    assert d._cc_slug("com,workable,apply)/api/v1/x", wk, "path") is None
    assert not d.good_slug("12345") and not d.good_slug("a)b") and d.good_slug("acme-ai")
    assert d.registrable("careers.acme.co.in") == "acme.co.in"
    assert d.registrable("www.acme.com") == "acme.com"
    assert d.related(lead("acme-labs"), "acme.ai")
    assert not d.related(lead("slice"), "bigpizza.com")
    text = "apply on linkedin.com. see acme.ai and www.acme.ai/blog. built on next.js"
    assert d.infer_website(text, lead("acme")) == "https://acme.ai"


def test_hn_posts_give_boards_or_sites():
    post = (
        "Acme AI | Backend Engineer | Remote<p>"
        '<a href="https:&#x2F;&#x2F;acme.ai">acme.ai</a> apply: '
        '<a href="https:&#x2F;&#x2F;jobs.ashbyhq.com&#x2F;acme">here</a>'
    )
    (one,) = d._hn_post_leads(post, "hn:december-2026")
    assert (one.ats, one.slug, one.name, one.website) == (
        "ashby",
        "acme",
        "Acme AI",
        "https://acme.ai",
    )
    (site,) = d._hn_post_leads('Beta | SWE<p><a href="https://beta.dev/careers">x</a>', "hn:x")
    assert (site.ats, site.slug, site.website) == ("site", "beta.dev", "https://beta.dev")
    assert d._hn_post_leads("Gamma | email me at jobs@gamma.com", "hn:x") == []


class Stop(Exception):
    pass


def test_check_saves_progress_so_a_stopped_run_keeps_its_work(tmp_path):
    leads_path, companies_path = tmp_path / "leads.json.gz", tmp_path / "companies.yaml"
    save_companies([], companies_path)
    leads: dict[str, d.Lead] = {}
    # Sorted by priority (website first, then key): linkedco and exactco are checked first.
    d.add_leads(
        leads,
        [
            lead("linkedco", "https://linkedco.com"),
            lead("exactco", "https://exactco.com"),
            lead("mentionco"),
            lead("missingco"),
            lead("otherco"),
        ],
        NOW,
    )
    d.save_leads(leads, leads_path)
    lines: list[str] = []

    def stop_after_first_save(line: str) -> None:
        lines.append(line)
        raise Stop  # the run dies right after its first save, like a CI timeout

    with client() as c, pytest.raises(Stop):
        d.run_check(c, leads_path, companies_path, NOW, 10, 2, 2, stop_after_first_save)
    assert len(lines) == 1 and lines[0].startswith("  checked 2/5, added ")
    status = {k.split(":", 1)[1]: v.status for k, v in d.load_leads(leads_path).items()}
    decided = {k for k, v in status.items() if v != "pending"}
    assert len(decided) == 2  # checks finish in any order; two were saved
    saved = {c.id for c in load_companies(companies_path)}
    # every lead saved as "added" has its company saved too
    assert {f"{k}.com" for k in decided if status[k] == "added"} == saved

    # The next run only checks what is left, and keeps the companies already found.
    lines.clear()
    with client() as c:
        report = d.run_check(c, leads_path, companies_path, NOW, 10, 2, 2, lines.append)
    assert report.checked == 3
    assert [x.split(",")[0] for x in lines] == ["  checked 2/3", "  checked 3/3"]
    ids = {c.id for c in load_companies(companies_path)}
    assert ids == {"linkedco.com", "exactco.com", "mentionco.com"}


def test_guess_domains_order_and_variants():
    got = d.guess_domains(lead("lenskartcareers"))
    assert got[:3] == ["lenskartcareers.com", "lenskartcareers.ai", "lenskartcareers.io"]
    assert "lenskart.com" in got and "lenskart.co.in" not in got  # 2nd base: top 4 TLDs only
    named = d.guess_domains(lead("acme-1", name="Acme Robotics Pvt Ltd"))
    assert "acmerobotics.com" in named and "acme-robotics.com" in named
    assert all("pvt" not in g and "ltd" not in g for g in named)
    assert len(d.guess_domains(lead("a-b_c.d", name="Some Long Name"))) <= d.MAX_GUESSES


def test_guessed_website_counts_only_when_it_links_the_exact_board(tmp_path):
    leads_path, companies_path = tmp_path / "leads.json.gz", tmp_path / "companies.yaml"
    guesses_path = tmp_path / "guesses.json.gz"
    found = [lead("pizzaco"), lead("slicey"), lead("lenskartcareers")]
    d.save_leads({x.key: x for x in found}, leads_path)
    VISITS.clear()
    report = d.run_check(
        client(), leads_path, companies_path, NOW, progress=None, guesses_path=guesses_path
    )
    got = d.load_leads(leads_path)
    assert got["ashby:pizzaco"].status == "added"
    assert "pizzaco.io (guessed, verified" in got["ashby:pizzaco"].note
    assert got["ashby:slicey"].status == "no_website"  # slicey.com exists but never links it
    assert got["ashby:lenskartcareers"].status == "added"  # board linked from lenskart.com/careers
    companies = {c.id: c for c in load_companies(companies_path)}
    assert set(companies) == {"pizzaco.io", "lenskart.com"}
    assert all(c.ats_linked for c in companies.values())
    assert report.guessed == 2 and report.verified == 2 and report.by_ats == {"ashby": 2}
    # every guessed site is remembered, so a later run asks none of them again
    assert guesses_path.exists() and report.sites_asked > 0
    later = NOW + timedelta(days=61)
    for x in got.values():
        x.status, x.checked_at = "pending", None
    d.save_leads(got, leads_path)
    VISITS.clear()
    again = d.run_check(
        client(),
        leads_path,
        tmp_path / "c2.yaml",
        NOW + timedelta(days=1),
        progress=None,
        guesses_path=guesses_path,
    )
    assert again.sites_asked == 0
    assert not set(VISITS) & {"pizzaco.com", "pizzaco.io", "slicey.com", "lenskart.com"}
    del later


def test_no_guess_flag_keeps_old_behaviour(tmp_path):
    leads_path = tmp_path / "leads.json.gz"
    d.save_leads({"ashby:pizzaco": lead("pizzaco")}, leads_path)
    d.run_check(client(), leads_path, tmp_path / "c.yaml", NOW, progress=None, guess=False)
    assert d.load_leads(leads_path)["ashby:pizzaco"].status == "no_website"


def test_board_patterns_for_new_systems():
    from pipeline.links import boards_in

    page = (
        '<a href="https://apply.workable.com/seekho/">Jobs</a>'
        '<a href="https://apply.workable.com/j/7B13E288CD">One job</a>'
        '<script src="https://apply.workable.com/api/v1/widget/accounts/sakana-ai"></script>'
        '<a href="https://bunq.recruitee.com/o/x">x</a> https://www.recruitee.com/'
        '<a href="https://ninjacart.freshteam.com/jobs">Careers</a>'
        ' https://support.freshteam.com/a <a href="https://cheq.zohorecruit.in/jobs/Careers">'
        " https://www.zohorecruit.com/"
    )
    assert set(boards_in(page)) == {
        ("workable", "seekho"),
        ("workable", "sakana-ai"),
        ("recruitee", "bunq"),
        ("freshteam", "ninjacart"),
        ("zoho_recruit", "cheq.zohorecruit.in"),
    }


def test_commoncrawl_finds_freshteam_and_zoho_hosts(monkeypatch):
    keys = {
        "com,freshteam,": ["com,freshteam,ninjacart)/jobs", "com,freshteam,support)/support/x"],
        "in,zohorecruit,": ["in,zohorecruit,cheq)/jobs/careers", "in,zohorecruit,cheq)/robots.txt"],
    }

    class FakeCC:
        collection = "CC-TEST"

        def __init__(self, client, collection=None):
            pass

        def keys(self, prefix):
            return iter(keys.get(prefix, []))

    monkeypatch.setattr(d, "CommonCrawl", FakeCC)
    found = {(x.ats, x.slug) for x in d.commoncrawl_leads(None, "CC-TEST")}
    assert found == {("freshteam", "ninjacart"), ("zoho_recruit", "cheq.zohorecruit.in")}


def test_older_crawls_are_read_once_and_only_for_indian_systems(monkeypatch):
    class FakeCC:
        def __init__(self, client, collection=None):
            self.collection = collection or "CC-3"

        def keys(self, prefix):
            if self.collection == "CC-1":
                raise RuntimeError("HTTP 503")
            name = self.collection.lower()
            return iter([f"com,keka,{name})/"] if prefix == "com,keka," else [f"{prefix}{name}/1"])

    class Client:
        def get(self, url):
            rows = [{"id": f"CC-{n}"} for n in (3, 2, 1, 0)]
            return type("R", (), {"json": lambda self: rows})()

    monkeypatch.setattr(d, "CommonCrawl", FakeCC)
    found = d.commoncrawl_leads(Client(), seen={"CC-0"})
    assert {x.slug for x in found if x.ats == "keka"} == {"cc-3", "cc-2"}  # 1 failed, 0 was read
    assert {x.sources[0] for x in found if x.ats == "greenhouse"} == {"commoncrawl:CC-3"}
    leads = {x.key: x for x in found}
    assert d.crawls_read(leads) == {"CC-3", "CC-2"}


def test_hosted_hiring_systems_are_never_a_company_website():
    with client() as c:
        site = lead("axmed.teamtailor.com", ats="site")
        assert d.check_lead(c, site, NOW).company is None and site.status == "no_board"
    assert d._ignored("axmed.teamtailor.com") and d._ignored("lobox.com")
    assert d._ignored("altais.zohorecruit.eu") and d._ignored("acme.freshteam.com")


def test_board_with_no_website_is_kept_unverified_only_with_india_jobs():
    from pipeline.fetchers.base import BoardResult
    from pipeline.models import Job

    def job(i, place):
        return Job(
            id=f"lever:acme-careers:{i}",
            company_id=d.PLACEHOLDER_ID,
            title=f"Engineer {i}",
            locations=[place],
            apply_url="https://jobs.lever.co/acme-careers/x",
            first_seen_at=NOW,
            last_seen_at=NOW,
            source="lever",
        )

    india = BoardResult("lever", "Acme-Careers", "ok", [job(1, "Pune"), job(2, "Berlin")])
    abroad = BoardResult("lever", "Acme-Careers", "ok", [job(3, "Berlin")])
    found = lead("Acme-Careers", ats="lever", name="Acme")
    res = d._board_only(client(), found, "lever", "Acme-Careers", india, NOW)
    c = res.company
    assert (
        found.status == "added" and "not verified yet" in found.note and "1 for India" in found.note
    )
    assert c.id == "acme-careers.lever" and d.board_only_id("lever", "Acme-Careers") == c.id
    assert c.website is None and not c.ats_linked and "no-website" in c.sources
    from pipeline.verify import verify

    checked = verify(india.jobs[0], c)
    assert not checked.verified and "No company website found yet" in checked.verify_reasons[1]
    other = lead("Acme-Careers", ats="lever", name="Acme")
    assert d._board_only(client(), other, "lever", "Acme-Careers", abroad, NOW).company is None
    assert other.status == "no_website"


def test_yc_leads_are_active_companies_that_hire_or_are_in_india():
    fixture = Path(__file__).parent / "fixtures" / "discover" / "yc_all.json"

    def serve(req):
        if req.url.path == "/robots.txt":
            return httpx.Response(404)
        assert str(req.url) == d.YC_ALL
        return httpx.Response(200, content=fixture.read_bytes())

    c = PoliteClient("t", transport=httpx.MockTransport(serve), sleep=lambda s: None)
    found = d.yc_leads(c)
    # Markupwand is inactive, Sculpt has no website
    assert [(x.slug, x.name) for x in found] == [
        ("razorpay.com", "Razorpay"),
        ("dripcapital.com", "Drip Capital"),
        ("dabba.com", "Wifi Dabba, Inc."),
        ("rescale.com", "Rescale"),
        ("gusto.com", "Gusto"),
    ]
    assert found[0].sources == ["yc:Winter 2015", "yc-india"]
    assert found[3].sources == ["yc:Winter 2012", "yc-hiring"]
    assert found[1].website == "https://dripcapital.com"


def test_listed_yc_companies_are_marked_with_their_batch(tmp_path):
    leads_path, companies_path = tmp_path / "leads.json.gz", tmp_path / "companies.yaml"
    rows = [("acme.com", "Acme"), ("other.com", "Other"), ("vercel.app", "Vercel")]
    save_companies(
        [Company(id=i, name=n, ats="ashby", ats_slug=n.lower()) for i, n in rows], companies_path
    )
    batch = ["yc:Winter 2025", "yc-hiring"]
    found = [
        lead("jobs.acme.com", ats="site", name="Acme", sources=batch),
        lead("tiny.vercel.app", ats="site", name="Tiny", sources=batch),
    ]
    d.save_leads({x.key: x for x in found}, leads_path)
    report = d.run_check(client(), leads_path, companies_path, NOW, progress=None, source="yc")
    got = {c.id: c.sources for c in load_companies(companies_path)}
    assert got == {"acme.com": ["yc:Winter 2025"], "other.com": [], "vercel.app": []}
    assert report.tagged == 1


def test_a_website_is_checked_again_once_we_can_read_its_hiring_system(tmp_path):
    leads_path, companies_path = tmp_path / "leads.json.gz", tmp_path / "companies.yaml"
    save_companies([], companies_path)
    rows = [("a.com", "uses gem:a"), ("b.com", "uses rippling:b"), ("c.com", "no careers page")]
    found = [lead(slug, ats="site") for slug, _ in rows]
    for x, (_, note) in zip(found, rows, strict=True):
        x.status, x.note, x.checked_at = "no_board", note, NOW.isoformat()
    d.save_leads({x.key: x for x in found}, leads_path)
    assert d.run_check(client(), leads_path, companies_path, NOW, progress=None).checked == 1


def test_a_board_linked_from_a_website_must_be_that_companys():
    site = lead("acme.com", ats="site", name="Acme Labs")
    assert d.board_is_theirs(site, "acmelabs", "", 3)
    assert d.board_is_theirs(site, "legacyname", "see acme.com for more", 3)
    assert d.board_is_theirs(site, "legacyname", "acme labs is hiring. join acme labs", 3)
    assert not d.board_is_theirs(site, "bigcustomer", "we use acme labs. join bigcustomer", 9)


def test_india_leads_are_checked_first():
    leads = [
        lead("zeta", "https://zeta.com"),
        lead("acme"),
        lead("b.in", ats="site", sources=["yc-india"]),
    ]
    assert [x.slug for x in sorted(leads, key=d._priority)] == ["b.in", "zeta", "acme"]


def test_check_adds_india_boards_without_a_website_unless_the_company_is_listed(tmp_path):
    leads_path, companies_path = tmp_path / "leads.json.gz", tmp_path / "companies.yaml"
    listed = Company(id="listedco.com", name="ListedCo", ats="lever", ats_slug="listedco")
    save_companies([listed], companies_path)
    found = [lead("punecareers", name="Pune Labs"), lead("listedco-jobs", name="ListedCo")]
    d.save_leads({x.key: x for x in found}, leads_path)
    report = d.run_check(client(), leads_path, companies_path, NOW, progress=None, guess=False)
    got = d.load_leads(leads_path)
    assert got["ashby:punecareers"].status == "added"
    assert got["ashby:listedco-jobs"].status == "known"
    ids = {c.id for c in load_companies(companies_path)}
    assert ids == {"listedco.com", "punecareers.ashby"} and report.unverified == 1


def test_leads_from_indian_hiring_systems_and_domains_come_first():
    leads = [
        lead("acme", "https://acme.com"),
        lead("zeta", "https://zeta.co.in"),
        lead("someco", ats="keka"),
        lead("x-india"),
    ]
    assert [x.slug for x in sorted(leads, key=d._priority)][-1] == "acme"


def test_import_takes_newer_results_and_rechecks_companies_a_dry_run_did_not_save():
    def at(slug, status, day):
        return d.Lead("ashby", slug, status=status, checked_at=day and f"2026-12-{day}T00:00:00")

    ours = {x.key: x for x in [at("a", "pending", None), at("b", "gone", "20")]}
    theirs = {
        x.key: x
        for x in [
            at("a", "empty", "10"),
            at("b", "added", "10"),
            at("c", "added", "10"),
            at("d", "added", "10"),
            at("e", "pending", None),
        ]
    }
    took = d.import_leads(ours, theirs, {("ashby", "c")})
    assert {k[-1]: v.status for k, v in ours.items()} == {
        "a": "empty",
        "b": "gone",  # ours is newer
        "c": "added",
        "d": "pending",  # its company was never saved: check again
        "e": "pending",
    }
    assert took["added"] == 2


def test_a_throttled_system_is_left_for_the_next_run(tmp_path):
    asked = []

    def busy(req):
        if req.url.path == "/robots.txt":
            return httpx.Response(404)
        asked.append(req.url.path)
        return httpx.Response(429)

    leads = {x.key: x for x in [lead(f"co{i}") for i in range(10)]}
    path = tmp_path / "leads.json.gz"
    d.save_leads(leads, path)
    c = PoliteClient("t", transport=httpx.MockTransport(busy), sleep=lambda s: None, retries=0)
    report = d.run_check(c, path, tmp_path / "c.yaml", NOW, workers=1, progress=None, guess=False)
    assert len(asked) == 3 and report.statuses["put off (throttled)"] == 7
    assert sum(x.status == "pending" for x in d.load_leads(path).values()) == 7


def test_check_can_be_limited_to_one_system_and_reports_by_system(tmp_path):
    path = tmp_path / "leads.json.gz"
    d.save_leads({x.key: x for x in [lead("silentco"), lead("someco", ats="lever")]}, path)
    report = d.run_check(
        client(), path, tmp_path / "c.yaml", NOW, progress=None, guess=False, only="ashby"
    )
    assert report.results == {"ashby": {"no_website": 1}}
    assert report.examples == {"ashby no_website": ["silentco"]}


def test_lead_table_counts_results_and_sources():
    leads = {x.key: x for x in [lead("a"), lead("b"), lead("c", ats="keka", sources=["cc:2026"])]}
    assert d.lead_table(leads) == [
        "  ashby: {'pending': 2} from {'test': 2}",
        "  keka: {'pending': 1} from {'cc': 1}",
    ]


def test_a_board_blocked_by_robots_txt_is_not_called_gone(tmp_path):
    def shut(req):
        body = "User-agent: *\nDisallow: /\n"
        return httpx.Response(200, text=body, headers={"content-type": "text/plain"})

    c = PoliteClient("t", transport=httpx.MockTransport(shut), sleep=lambda s: None)
    assert d.check_lead(c, lead("acme"), NOW).lead.status == "blocked"


def test_recheck_by_result_and_system():
    leads = {x.key: x for x in [lead("a", ats="keka"), lead("b"), lead("c")]}
    for x in leads.values():
        x.status = "gone"
    leads["ashby:c"].status = "no_website"
    assert d.recheck(leads, ["keka:gone", "no_website"]) == 2
    assert leads["ashby:b"].status == "gone"


def test_startups_with_a_website_become_leads(tmp_path):
    rows = [
        {"id": "foo.in", "name": "Foo", "region": "india"},
        {"id": "bar.com", "name": "Bar", "region": "us"},
        {"id": "name:baz", "name": "Baz", "region": "india"},
        {"id": "linkedin.com", "name": "Qux", "region": "india"},  # not its own site
    ]
    front, older = tmp_path / "startups.json", tmp_path / "startups_older.json"
    front.write_text(json.dumps({"startups": rows[:2]}), encoding="utf-8")
    older.write_text(json.dumps({"startups": rows[2:]}), encoding="utf-8")
    found = d.startup_leads([front, older, tmp_path / "missing.json"])
    assert [(x.key, x.sources) for x in found] == [
        ("site:foo.in", ["india:startups"]),
        ("site:bar.com", ["startups"]),
    ]
    assert sorted(found, key=d._priority)[0].slug == "foo.in"


FEED = Path(__file__).parent / "fixtures" / "discover" / "workable_feed.xml"


def test_workable_feed_gives_companies_with_recent_india_jobs(monkeypatch):
    now = datetime(2026, 12, 23, tzinfo=UTC)
    # the feed also holds an Indian job from 2021 and one in the US
    assert list(d.workable_companies(FEED, now)) == ["CIMMYT"]

    class Client:
        def __init__(self):
            self.asked = []

        def download(self, url, path):
            path.write_bytes(FEED.read_bytes())

        def get(self, url, cache=True):
            self.asked.append(url)
            text = '<link href="https://apply.workable.com/cimmyt-1/j/7264DD2B1F">'
            return type("R", (), {"text": text})()

    web = Client()
    found = d.workable_leads(web, {}, now)
    assert [(x.slug, x.website) for x in found] == [("cimmyt-1", "https://cimmyt.org")]
    assert len(web.asked) == 1 and d._priority(found[0])[0] == 0
    # known by name: no request, and an empty board is due again
    old = lead("cimmyt-1", ats="workable", name="CIMMYT")
    old.status = "empty"
    d.workable_leads(web, {old.key: old}, now)
    assert len(web.asked) == 1 and old.status == "pending"


def test_slow_systems_list_only_boards_open_to_india(monkeypatch):
    from pipeline.fetchers.base import BoardResult, build_job
    from pipeline.models import Company

    def board(place, name=None):
        def fetch(client, company: Company, now, known):
            job = build_job(
                company=company, ats="keka", slug="acme", raw_id=1, title="Engineer",
                apply_url="https://acme.keka.com/careers/jobdetails/1", now=now, locations=[place],
            )  # fmt: skip
            return BoardResult("keka", "acme", "ok", [job], company_name=name)

        return fetch

    def result(place, name=None):
        monkeypatch.setitem(d.FETCHERS, "keka", board(place, name))
        with client() as c:
            return d.check_lead(c, lead("acme", ats="keka"), NOW)

    assert result("Berlin").lead.status == "no_india"
    added = result("Pune, India")
    assert added.lead.status == "added" and d.recent_india(added.jobs, NOW) == 1
    assert result("Pune, India", "AV Staffing Solutions").lead.status == "agency"


def test_curated_employers_are_website_leads():
    found = d.curated_leads(Path(__file__).parents[2] / "data" / "seed_curated.yaml")
    assert len(found) > 200 and all(x.ats == "site" and "/" not in x.slug for x in found)
    assert len({x.slug for x in found}) == len(found)


# ---- Brian's Job Search catalog ----


def test_catalog_gives_oracle_zoho_and_indian_boards():
    import gzip

    data = {
        "fields": ["source", "token", "name", "industry", "country", "career_url"],
        "rows": [
            ["oracle", "x.fa.em2.oraclecloud.com:CX_1", "Acme Bank", "banking", "india", ""],
            ["oracle", "evil.example:CX", "Not Oracle", "", "", ""],
            ["zoho", "kitepay:in", "Kitepay", "", "india", ""],
            ["zoho", "tidewell", "Tidewell", "", "united states", ""],
            ["greenhouse", "quietco", "Quietco", "", "india", ""],
            ["greenhouse", "elsewhere", "Elsewhere", "", "united states", ""],
            ["adp", "123", "Unread system", "", "india", ""],
        ],
    }
    body = gzip.compress(json.dumps(data).encode())

    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(200, content=body)

    client = PoliteClient("x", transport=httpx.MockTransport(handler), sleep=lambda _: None)
    leads = d.catalog_leads(client)
    assert [(x.ats, x.slug) for x in leads] == [
        ("oracle", "x.fa.em2.oraclecloud.com/CX_1"),
        ("zoho_recruit", "kitepay.zohorecruit.in"),
        ("zoho_recruit", "tidewell.zohorecruit.com"),
        ("greenhouse", "quietco"),
    ]
    assert all(x.status == "pending" and d.CATALOG_SOURCE in x.sources for x in leads)
    # Companies placed in India are asked first.
    first = sorted(leads, key=d._priority)[:3]
    assert "tidewell.zohorecruit.com" not in [x.slug for x in first]


def test_oracle_names_are_cleaned_or_left_out():
    host = "fa-ekwr-saasfaprod1.fa.ocs.oraclecloud.com"
    assert d.oracle_name("Onity External Career Site", "ebxr.fa.us2.oraclecloud.com") == "Onity"
    assert d.oracle_name("Goldman Sachs Lateral Hiring", "hdpc.fa.us2.oraclecloud.com") == (
        "Goldman Sachs"
    )
    assert d.oracle_name("Fa Ekwr Saasfaprod1 (CX_1)", host) is None
    assert d.oracle_name("Hcfa (CX_5001)", "hcfa.fa.us2.oraclecloud.com") is None
    for name in ("Global Payments", "SITE Centers", "Clean Harbors"):
        assert d.oracle_name(name, "abcd.fa.us2.oraclecloud.com") == name
    assert d.oracle_name("Ford Global Career Site", "efds.fa.em5.oraclecloud.com") == "Ford"


def test_a_board_other_sources_know_is_not_held_to_the_catalog_test():
    both = d.Lead("greenhouse", "acme", sources=["career-ops", d.CATALOG_SOURCE, "india:catalog"])
    assert not d._only_catalog(both)
    assert d._only_catalog(d.Lead("oracle", "x", sources=[d.CATALOG_SOURCE, "india:catalog"]))


def _oracle_job(n: int, title: str, site: str) -> Job:
    slug = f"abcd.fa.us2.oraclecloud.com/{site}"
    return Job(
        id=f"oracle:{slug}:{n}",
        company_id="x.invalid",
        title=title,
        locations=["Pune, India"],
        apply_url="https://abcd.fa.us2.oraclecloud.com/",
        posted_at=NOW,
        first_seen_at=NOW,
        last_seen_at=NOW,
        level="senior" if "Senior" in title else None,
        source="oracle",
    )


def test_a_bulk_catalog_gives_each_employer_once_and_only_with_a_fitting_job(tmp_path, monkeypatch):
    boards = {
        "CX": ["Software Engineer", "Data Analyst", "Cook"],
        "CX_1": ["Software Engineer", "Data Analyst"],  # the same jobs through a second door
        "CX_2": ["Staff Nurse", "Senior Software Engineer"],
    }

    def fetch(_client, company, _now, _known):
        site = company.ats_slug.partition("/")[2]
        jobs = [_oracle_job(n, t, site) for n, t in enumerate(boards[site])]
        return BoardResult("oracle", company.ats_slug, "ok", jobs)

    monkeypatch.setitem(d.FETCHERS, "oracle", fetch)
    leads = {}
    for site in boards:
        slug = f"abcd.fa.us2.oraclecloud.com/{site}"
        lead = d.Lead("oracle", slug, "Acme Bank", sources=[d.CATALOG_SOURCE])
        leads[lead.key] = lead
    d.save_leads(leads, tmp_path / "leads.gz")
    save_companies([], tmp_path / "c.yaml")
    report = d.run_check(
        client(), tmp_path / "leads.gz", tmp_path / "c.yaml", NOW, workers=1, progress=None
    )
    assert report.statuses == {"added": 1, "known": 1, "no_fit": 1}
    assert [c.name for c in load_companies(tmp_path / "c.yaml")] == ["Acme Bank"]


def test_a_second_oracle_site_is_compared_with_the_one_listed_before(monkeypatch):
    host = "abcd.fa.us2.oraclecloud.com"
    monkeypatch.setattr(d.oracle, "first_ids", lambda _c, slug: {"0", "1", "2"})
    campus = Company(id="abcd.oracle", name="Acme", ats="oracle", ats_slug=f"{host}/Campus")
    same = [_oracle_job(n, "SDE", "Campus") for n in (0, 1)]
    other = [_oracle_job(n, "SDE", "Campus") for n in (7, 8)]
    assert d._listed_there(None, campus, same, {}, {host: [f"{host}/CX"]})
    assert not d._listed_there(None, campus, other, {}, {host: [f"{host}/CX"]})
