"""Plain job lists and the look over a company's website. The pages are written for these
tests, after layouts seen on real careers pages."""

from datetime import UTC, datetime, timedelta

import httpx

from pipeline import careers, state
from pipeline.companies import SUPPORTED
from pipeline.fetchers import FETCHERS, joblist
from pipeline.http import PoliteClient
from pipeline.models import Company
from pipeline.verify import verify

NOW = datetime(2026, 12, 21, 14, 0, tzinfo=UTC)
LONG = "<p>What you will do. Requirements: Python and SQL.</p>" + "<p>We build things.</p>" * 60

CARDS = """<html><head><title>Careers at Acme</title></head><body>
<nav><a href="/product-manager-tool">Product Manager tool</a></nav>
<h1>Careers</h1><p>We are hiring engineers and designers.</p>
<a href="/careers/backend-engineer"><h3>Backend Engineer</h3><p>Bengaluru, India</p><p>Apply</p></a>
<a href="/careers/design-intern"><h3>Design Intern</h3><p>Remote (India)</p></a>
<a href="/blog/how-to-hire-an-engineer">How to hire an engineer</a>
<footer><a href="/careers/privacy">Privacy</a></footer></body></html>"""

APPLY_LINKS = """<main><h2>Open roles</h2>
<div><h3>Data Analyst</h3><span>Pune</span><a href="/jobs/12">View details</a></div>
<div><h3>Growth Marketing</h3><span>Pune</span><a href="/jobs/13">View details</a></div>
<div><h3>SDE 1</h3><span>Hyderabad</span><a href="/jobs/14">Apply now →</a></div></main>"""


def page(title, extra=LONG):
    return f"<html><head><title>{title} | Acme</title></head><body><h1>{title}</h1>{extra}</body>"


def site(pages: dict[str, str]) -> PoliteClient:
    def serve(req: httpx.Request) -> httpx.Response:
        if req.url.host != "acme.com" or req.url.path not in pages:
            return httpx.Response(404)
        return httpx.Response(200, text=pages[req.url.path])

    return PoliteClient("t", transport=httpx.MockTransport(serve), sleep=lambda s: None)


ACME = {
    "/": '<a href="/careers">Careers</a>',
    "/careers": CARDS,
    "/careers/backend-engineer": page("Backend Engineer"),
    "/careers/design-intern": page("Design Intern"),
}


def test_reads_titles_and_places_from_cards():
    jobs = joblist.jobs_in(CARDS, "https://acme.com/careers")
    assert [(j.title, j.places) for j in jobs] == [
        ("Backend Engineer", ["Bengaluru, India"]),
        ("Design Intern", ["Remote (India)"]),
    ]


def test_reads_the_heading_above_an_apply_link():
    jobs = joblist.jobs_in(APPLY_LINKS, "https://acme.com/jobs")
    # "Growth Marketing" names no role, so it is left out rather than guessed at
    assert [(j.title, j.places) for j in jobs] == [
        ("Data Analyst", ["Pune"]),
        ("SDE 1", ["Hyderabad"]),
    ]


def test_titles_are_roles_not_articles_or_departments():
    for good in ("Senior Backend Engineer (Go)", "Founder's Office", "AI Intern", "Head of Sales"):
        assert joblist.is_title(good), good
    for bad in (
        "Engineering",
        "Meet our engineers",
        "Hire a developer",
        "Why we moved to Go",
        "Software Engineer Interview Questions",
        "Our engineers ship every day.",
    ):
        assert not joblist.is_title(bad), bad


def test_pages_that_are_not_job_lists_give_nothing():
    blog = '<a href="/blog/lead-engineer">Lead Engineer</a><a href="/blog/x">Our year</a>'
    assert joblist.jobs_in(blog, "https://acme.com/careers") == []
    assert joblist.jobs_in(CARDS, "https://acme.com/about") == []
    elsewhere = '<a href="https://jobs.example.org/careers/1">Backend Engineer</a>'
    assert joblist.jobs_in(elsewhere, "https://acme.com/careers") == []


def test_probe_needs_real_job_pages():
    with site(ACME) as c:
        jobs, why = joblist.probe(c, CARDS, "https://acme.com/careers", ["acme"])
        assert len(jobs) == 2 and not why
    thin = {**ACME, "/careers/design-intern": page("Design Intern", "<p>Email us</p>")}
    with site(thin) as c:
        assert joblist.probe(c, CARDS, "https://acme.com/careers", ["acme"])[0] == []
    other = {**ACME, "/careers/design-intern": page("Life at Acme")}
    with site(other) as c:
        assert joblist.probe(c, CARDS, "https://acme.com/careers", ["acme"])[0] == []


def test_a_platform_that_lists_other_employers_is_refused():
    def job(title, tail):
        return f"<html><head><title>{title}{tail}</title></head><h1>{title}</h1>{LONG}"

    names = ["acme", "Acme Labs"]
    assert joblist.other_employer(job("Designer", " at Globex | Acme"), "Designer", names)
    assert joblist.other_employer(job("Designer", " | Globex"), "Designer", names) == "Globex"
    for own in (
        " at Acme, Zurich",
        " | Acme Labs",
        " | Careers at Acme",
        " - Berlin",
        " | Remote",
        "",
    ):
        assert joblist.other_employer(job("Designer", own), "Designer", names) is None, own
    platform = {
        **ACME,
        "/careers/backend-engineer": job("Backend Engineer", " at Globex | Acme"),
        "/careers/design-intern": job("Design Intern", " at Initech | Acme"),
    }
    with site(platform) as c:
        jobs, why = joblist.probe(c, CARDS, "https://acme.com/careers", names)
    assert not jobs and "other employers" in why


def test_the_list_is_the_page_above_a_job_the_homepage_links():
    direct = {**ACME, "/": '<a href="/careers/backend-engineer">We are hiring!</a>'}
    with site(direct) as c:
        assert careers.find(c, "https://acme.com", SUPPORTED, NOW).slug == "acme.com/careers"


def test_a_single_job_page_is_not_taken_for_the_list():
    one = page("Data Analyst", LONG + CARDS)
    assert joblist.is_one_job(one) and not joblist.is_one_job(CARDS)
    pages = {**ACME, "/": '<a href="/jobs/data-analyst">Jobs</a>', "/jobs/data-analyst": one}
    del pages["/careers"]
    with site(pages) as c:
        assert careers.find(c, "https://acme.com", SUPPORTED, NOW).ats is None


def test_a_dead_link_falls_back_to_the_homepage():
    moved = {**ACME, "/": '<a href="/work/careers">Careers</a>', "/work/careers": CARDS}
    del moved["/careers"]
    with site(moved) as c:
        found = careers.find(c, "https://acme.com/careers", SUPPORTED, NOW)
    assert found.slug == "acme.com/work/careers"


def test_places_on_a_job_page():
    def places(html):
        return joblist.page_places(f"<h1>QA Engineer</h1>{html}", "QA Engineer")

    assert places("<div><span>Location</span><span>Pune, India</span></div>") == ["Pune, India"]
    assert places("<p>📍 Location: Bengaluru</p>") == ["Bengaluru"]
    assert places("<p>2261 Market Street #4486 San Francisco</p>") == []


def test_find_prefers_a_hiring_system_then_a_list_and_says_why_not():
    def found(pages):
        with site(pages) as c:
            return careers.find(c, "https://acme.com", SUPPORTED, NOW)

    assert (found(ACME).ats, found(ACME).slug) == ("careers_list", "acme.com/careers")
    ashby = {**ACME, "/careers": CARDS + '<a href="https://jobs.ashbyhq.com/acme">Jobs</a>'}
    assert (found(ashby).ats, found(ashby).slug) == ("ashby", "acme")
    rippling = {"/": '<a href="/careers">x</a>', "/careers": "https://ats.rippling.com/acme/jobs"}
    assert found(rippling).note == "uses rippling:acme"
    assert found({"/": "<p>Hi</p>"}).note == "no careers page"
    assert found({"/": "Hi", "/careers": "We have no open positions"}).note == (
        "careers page, says no openings"
    )
    shell = "<div id=root></div>"  # an app that answers every address the same way
    assert found({"/": shell, "/careers": shell, "/jobs": shell}).note == "needs JavaScript"


def test_new_titles_are_flagged_and_a_redesign_closes_nothing():
    acme = Company(
        id="acme.com", name="Acme", ats="careers_list", ats_slug="acme.com/careers", ats_linked=True
    )
    st = state.State()

    def run(pages, now):
        with site(pages) as c:
            res = FETCHERS["careers_list"](
                c, acme, now, st.known_ids("careers_list:" + acme.ats_slug)
            )
        return res, state.merge(st, [(acme, res)], now)

    res, _ = run(ACME, NOW)
    assert res.status == "ok" and all(j.baseline for j in st.open_jobs())  # age unknown
    job = next(j for j in st.open_jobs() if j.title == "Backend Engineer")
    checked = verify(job, acme)
    assert checked.verified and any("no posting date" in r for r in checked.verify_reasons)

    more = CARDS.replace("<footer>", '<a href="/careers/qa"><h3>QA Engineer</h3></a><footer>')
    grown = {
        **ACME,
        "/careers": more,
        "/careers/qa": page("QA Engineer", "<p>Location: Pune</p>" + LONG),
    }
    _, report = run(grown, NOW + timedelta(hours=12))
    (new,) = [st.jobs[i] for i in report.new]
    assert new.title == "QA Engineer" and not new.baseline and new.locations == ["Pune"]
    # The place came from the job's own page, which is read once; it must not be lost later.
    run(grown, NOW + timedelta(hours=24))
    assert st.jobs[new.id].locations == ["Pune"]

    res, report = run({**ACME, "/careers": "<h1>New look</h1>"}, NOW + timedelta(hours=36))
    assert res.status == "error" and not report.closed
    empty = {**ACME, "/careers": "There are no open positions right now."}
    res, report = run(empty, NOW + timedelta(hours=48))
    assert res.status == "empty" and len(report.closed) == 3
