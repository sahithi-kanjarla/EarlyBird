from datetime import UTC, datetime, timedelta

import httpx
import pytest

from pipeline import discover as d
from pipeline.companies import load_companies, save_companies
from pipeline.http import PoliteClient
from pipeline.models import Company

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
    "linkedco": [ashby_job(1, "Build things.")],
    "mentionco": [ashby_job(2, "Learn more at https://www.mentionco.com/about")],
    "exactco": [ashby_job(3, "No links here.")],
    "otherco": [ashby_job(4, "Read about us at https://bigpizza.com")],
    "silentco": [ashby_job(5, "Nothing.")],
    "emptyco": [],
}
SITES = {
    "linkedco.com": '<a href="https://jobs.ashbyhq.com/linkedco">Jobs</a>',
    "founder.com": '<a href="https://jobs.ashbyhq.com/linkedco">Jobs</a>',
}


def handler(req: httpx.Request) -> httpx.Response:
    host, path = req.url.host, req.url.path
    if path == "/robots.txt":
        return httpx.Response(404)
    if host == "api.ashbyhq.com":
        slug = path.rsplit("/", 1)[1]
        if slug in BOARDS:
            return httpx.Response(200, json={"jobs": BOARDS[slug]})
        return httpx.Response(404, text="Not Found")
    if host in SITES and path == "/":
        return httpx.Response(200, text=SITES[host])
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
        "founder.com": "known",  # its board (linkedco) was added in the same batch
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
    assert d._cc_slug("com,keka,acme)/careers/jobdetails/9", "com,keka,", "host") == "acme"
    assert d._cc_slug("com,keka,acme)/hrms", "com,keka,", "host") is None
    assert d._cc_slug("com,keka,cdn)/careers/x", "com,keka,", "host") is None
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
    assert lines == ["  checked 2/5, added 2 so far"]
    status = {k.split(":", 1)[1]: v.status for k, v in d.load_leads(leads_path).items()}
    assert status["linkedco"] == status["exactco"] == "added"
    assert {status["mentionco"], status["missingco"], status["otherco"]} == {"pending"}
    assert {c.id for c in load_companies(companies_path)} == {"linkedco.com", "exactco.com"}

    # The next run only checks what is left, and keeps the companies already found.
    lines.clear()
    with client() as c:
        report = d.run_check(c, leads_path, companies_path, NOW, 10, 2, 2, lines.append)
    assert report.checked == 3
    assert lines == ["  checked 2/3, added 1 so far", "  checked 3/3, added 1 so far"]
    ids = {c.id for c in load_companies(companies_path)}
    assert ids == {"linkedco.com", "exactco.com", "mentionco.com"}
