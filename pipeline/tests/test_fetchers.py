from datetime import UTC, datetime
from pathlib import Path

from pipeline.fetchers import FETCHERS
from pipeline.models import Company

NOW = datetime(2026, 12, 21, 14, 0, tzinfo=UTC)


def company(ats, slug, domain="example.com"):
    return Company(id=domain, name=slug, ats=ats, ats_slug=slug)


def test_greenhouse_first_fetch_gets_descriptions(client, fake_ats):
    res = FETCHERS["greenhouse"](client, company("greenhouse", "stripe", "stripe.com"), NOW, set())
    assert res.status == "ok" and len(res.jobs) == 5
    j = res.jobs[0]
    assert j.id.startswith("greenhouse:stripe:") and j.company_id == "stripe.com"
    assert j.posted_at and j.posted_at.tzinfo is not None
    assert j.description and "&lt;" not in j.description and "<div" not in j.description
    assert len(j.description) <= 1010
    assert any(x.type == "internship" for x in res.jobs)  # "Finance & Strategy Intern"
    # every job is new (a first fetch): one ?content=true call, not one call per job
    assert sum("content=true" in c for c in fake_ats.calls) == 1
    assert not any("/jobs/" in c for c in fake_ats.calls)


def test_greenhouse_few_new_jobs_are_fetched_by_id(client, fake_ats):
    first = FETCHERS["greenhouse"](
        client, company("greenhouse", "stripe", "stripe.com"), NOW, set()
    )
    known = {j.id for j in first.jobs[1:]}  # one of five is new
    fake_ats.calls.clear()
    again = FETCHERS["greenhouse"](
        client, company("greenhouse", "stripe", "stripe.com"), NOW, known
    )
    assert again.status == "ok" and sum(j.description is not None for j in again.jobs) == 1
    assert sum("/jobs/" in c for c in fake_ats.calls) == 1
    assert not any("content=" in c for c in fake_ats.calls)


def test_greenhouse_known_jobs_skip_description_calls(client, fake_ats):
    first = FETCHERS["greenhouse"](client, company("greenhouse", "groww"), NOW, set())
    known = {j.id for j in first.jobs}
    fake_ats.calls.clear()
    again = FETCHERS["greenhouse"](client, company("greenhouse", "groww"), NOW, known)
    assert again.status == "ok" and all(j.description is None for j in again.jobs)
    assert not any("/jobs/" in c or "content=" in c for c in fake_ats.calls)


def test_lever_parses_postings(client):
    res = FETCHERS["lever"](client, company("lever", "palantir"), NOW, set())
    assert res.status == "ok" and len(res.jobs) == 5
    assert all(j.apply_url.host == "jobs.lever.co" for j in res.jobs)
    assert any(j.type == "internship" for j in res.jobs)
    assert {j.remote for j in res.jobs} <= {"onsite", "hybrid", "remote"}


def test_lever_empty_board(client):
    res = FETCHERS["lever"](client, company("lever", "spotify"), NOW, set())
    assert res.status == "empty" and res.fetched


def test_ashby_parses_salary_and_intern_title(client):
    res = FETCHERS["ashby"](client, company("ashby", "ramp"), NOW, set())
    assert res.status == "ok"
    titles = {j.title: j for j in res.jobs}
    assert titles["Risk Strategy Intern"].type == "internship"
    assert any(j.salary and j.salary.min for j in res.jobs)


def test_unknown_slugs_are_not_found(client):
    for ats in set(FETCHERS) - {"amazon"}:  # Amazon's site has no other companies on it
        res = FETCHERS[ats](client, company(ats, "nope-404"), NOW, set())
        assert res.status == "not_found" and not res.fetched


def test_keka_parses_dates_salary_and_places(client):
    res = FETCHERS["keka"](client, company("keka", "scimplify", "scimplify.com"), NOW, set())
    assert res.status == "ok" and len(res.jobs) == 5
    job = res.jobs[0]
    assert job.id == "keka:scimplify:101318"
    assert str(job.apply_url) == "https://scimplify.keka.com/careers/jobdetails/101318"
    assert job.posted_at == datetime(2026, 12, 21, 12, 25, 4, 707000, tzinfo=UTC)
    assert job.locations == ["Attibele, India"]
    assert job.salary and job.salary.currency == "INR" and job.salary.max == 1_000_000
    assert job.description and "<" not in job.description
    assert res.jobs[1].salary is None  # Keka sends an empty range when no salary is shown


def test_keka_short_fraction_dates():
    from pipeline.fetchers.keka import parse_date

    assert parse_date("2026-12-09T12:04:55.9Z") == datetime(2026, 12, 9, 12, 4, 55, 900000, UTC)
    assert parse_date("2026-12-09T12:04:55Z") == datetime(2026, 12, 9, 12, 4, 55, tzinfo=UTC)
    assert parse_date(None) is None and parse_date("soon") is None


def test_keka_apply_host_counts_as_ats(client):
    from pipeline.verify import apply_host_ok

    c = company("keka", "bondada", "bondada.in")
    res = FETCHERS["keka"](client, c, NOW, set())
    assert res.jobs and all(apply_host_ok(j, c) for j in res.jobs)


def test_workable_parses_jobs_and_day_dates(client):
    res = FETCHERS["workable"](client, company("workable", "seekho", "seekho.in"), NOW, set())
    assert res.status == "ok" and len(res.jobs) == 2
    intern = next(j for j in res.jobs if "Intern" in j.title)
    assert intern.type == "internship"  # title wins over employment_type "Temporary"
    assert intern.id == "workable:seekho:7B13E288CD"
    assert str(intern.apply_url) == "https://apply.workable.com/j/7B13E288CD"
    assert intern.locations == ["Bengaluru, Karnataka, India"]
    # published_on is a bare date: noon UTC that day
    assert intern.posted_at == datetime(2026, 12, 15, 12, 0, tzinfo=UTC)
    assert intern.description and "<" not in intern.description
    freshers = next(j for j in res.jobs if "Freshers" in j.title)
    assert freshers.type == "new_grad"


def test_workable_apply_host_counts_as_ats(client):
    from pipeline.verify import apply_host_ok

    c = company("workable", "sakana-ai", "sakana.ai")
    res = FETCHERS["workable"](client, c, NOW, set())
    assert res.status == "ok" and len(res.jobs) == 5
    assert all(apply_host_ok(j, c) for j in res.jobs)


def test_recruitee_parses_offers(client):
    res = FETCHERS["recruitee"](
        client, company("recruitee", "channable", "channable.com"), NOW, set()
    )
    assert res.status == "ok" and len(res.jobs) == 5
    job = next(j for j in res.jobs if j.title == "Customer Success Manager France")
    assert job.id.startswith("recruitee:channable:")
    assert job.posted_at == datetime(2026, 12, 8, 9, 0, 31, tzinfo=UTC)
    assert job.remote == "hybrid" and job.locations == ["Utrecht, Netherlands"]
    assert job.salary and job.salary.min == 3750 and job.salary.currency == "EUR"
    assert job.salary.interval == "month"
    assert job.type == "contract"  # fulltime_fixed_term
    assert job.apply_url.host == "jobs.channable.com"  # the company's own domain


def test_recruitee_job_links_on_company_or_recruitee_domain(client):
    from pipeline.verify import apply_host_ok

    for slug, domain in (("bunq", "bunq.com"), ("lenskartcareers", "lenskart.com")):
        c = company("recruitee", slug, domain)
        res = FETCHERS["recruitee"](client, c, NOW, set())
        assert res.jobs and all(apply_host_ok(j, c) for j in res.jobs)
    lenskart = FETCHERS["recruitee"](client, company("recruitee", "lenskartcareers"), NOW, set())
    assert any(j.type == "internship" for j in lenskart.jobs)
    assert all("India" in j.locations[0] for j in lenskart.jobs)


def test_day_time_is_noon_utc_and_never_in_the_future():
    from pipeline.fetchers.base import day_time

    assert day_time("2026-12-20", NOW) == datetime(2026, 12, 20, 12, tzinfo=UTC)
    early = datetime(2026, 12, 21, 3, 0, tzinfo=UTC)
    assert day_time("2026-12-21", early) == early
    assert day_time("", NOW) is None and day_time("soon", NOW) is None


def test_careers_page_reads_jobposting_from_job_pages(client):
    c = Company(
        id="railway.com",
        name="Railway",
        ats="careers_page",
        ats_slug="railway.com/careers",
        ats_linked=True,
    )
    res = FETCHERS["careers_page"](client, c, NOW, set())
    # 17 job links on the page; three are recorded, the rest answer 404 and are skipped
    assert res.status == "ok" and len(res.jobs) == 3
    job = next(j for j in res.jobs if j.apply_url.path == "/careers/infra-platform")
    assert job.title == "Senior Infra Engineer: Platform"
    assert job.id.startswith("careers_page:railway.com/careers:")
    assert job.remote == "remote" and job.type == "full_time"
    assert job.posted_at == datetime(2022, 5, 26, 9, 48, tzinfo=UTC)
    from pipeline.verify import verify

    checked = verify(job, c)
    assert checked.verified and checked.verify_reasons[0] == "From Railway's own careers page"


def test_careers_page_skips_other_employers_jobs(client):
    """Lobox is a jobs platform: its posting names another employer, so it is not Lobox's."""
    c = Company(
        id="lobox.com",
        name="Lobox",
        ats="careers_page",
        ats_slug="lobox.com/jobs/job-details/agent",
    )
    res = FETCHERS["careers_page"](client, c, NOW, set())
    assert res.status == "empty" and not res.jobs


def test_postings_in_handles_graph_lists_and_broken_blocks():
    from pipeline.fetchers.jsonld import own_posting, postings_in

    page = (
        '<script type="application/ld+json">{"@graph": [{"@type": "Organization"},'
        ' {"@type": "JobPosting", "title": "A"}]}</script>'
        '<script type="application/ld+json">[{"@type": "ItemList", "itemListElement":'
        ' [{"item": {"@type": ["JobPosting"], "title": "B"}}]}]</script>'
        '<script type="application/ld+json">{broken</script>'
    )
    assert [p["title"] for p in postings_in(page)] == ["A", "B"]
    acme = Company(id="acme.com", name="Acme Labs")
    assert own_posting(
        {"hiringOrganization": {"name": "Other Co", "url": "https://jobs.acme.com"}}, acme
    )
    assert own_posting({"hiringOrganization": "ACME Labs Inc"}, acme)
    assert not own_posting({"hiringOrganization": {"name": "Pizza Hut"}}, acme)


def test_freshteam_reads_job_pages_linked_from_the_list(client, fake_ats):
    res = FETCHERS["freshteam"](
        client, company("freshteam", "ninjacart", "ninjacart.com"), NOW, set()
    )
    assert res.status == "ok" and len(res.jobs) == 3
    assert res.company_name == "63 Ideas Infolabs Private Limited (Ninjacart)"
    j = next(x for x in res.jobs if x.title == "Sales HRBP")
    assert j.id == "freshteam:ninjacart:1d8yS9-LquXv"
    assert j.posted_at is None  # datePosted moves on some boards: not a publish date
    assert j.locations == ["Bangalore, Karnataka, India"] and j.description
    assert str(j.apply_url).startswith("https://ninjacart.freshteam.com/jobs/1d8yS9-LquXv/")
    assert j.type == "full_time"
    # one list page plus one page per job
    assert sum("freshteam.com/jobs" in c for c in fake_ats.calls) == 4


def test_freshteam_empty_unknown_and_other_themes(client, fake_ats):
    from pipeline.fetchers import freshteam

    empty = FETCHERS["freshteam"](client, company("freshteam", "amberstudent"), NOW, set())
    assert empty.status == "empty"
    gone = FETCHERS["freshteam"](client, company("freshteam", "nosuchco"), NOW, set())
    assert gone.status == "not_found"
    # a job page that fails: the board is an error, not a shorter list (that would close jobs)
    fake_ats.edit[("freshteam", "ninjacart")] = lambda path: "1d8yS9" not in path
    broken = FETCHERS["freshteam"](client, company("freshteam", "ninjacart"), NOW, set())
    assert broken.status == "error" and "1 of 3" in broken.error
    page = (Path(__file__).parent / "fixtures" / "freshteam" / "kwtsteel.html").read_text(
        encoding="utf-8"
    )
    assert len(freshteam.job_links(page)) == 20  # a different list-page theme, same links


def test_zoho_recruit_reads_the_jobs_on_the_careers_page(client, fake_ats):
    res = FETCHERS["zoho_recruit"](
        client, company("zoho_recruit", "drinkprime.zohorecruit.in", "drinkprime.in"), NOW, set()
    )
    assert res.status == "ok" and len(res.jobs) == 8 and res.company_name == "DrinkPrime"
    j = res.jobs[0]
    assert j.id == "zoho_recruit:drinkprime.zohorecruit.in:219535000000568081"
    assert j.title == "Senior QA Developer" and j.locations == ["Bangalore South, Karnataka, India"]
    assert j.posted_at and j.posted_at.date().isoformat() == "2026-06-19"
    assert str(j.apply_url).startswith(
        "https://drinkprime.zohorecruit.in/jobs/Careers/219535000000568081/"
    )
    assert fake_ats.calls[-1] == "https://drinkprime.zohorecruit.in/jobs/Careers"
    cheq = FETCHERS["zoho_recruit"](
        client, company("zoho_recruit", "cheq.zohorecruit.in"), NOW, set()
    )
    assert cheq.status == "ok" and all(x.posted_at is None for x in cheq.jobs)  # no Date_Opened
    gone = FETCHERS["zoho_recruit"](
        client, company("zoho_recruit", "nosuchco.zohorecruit.in"), NOW, set()
    )
    assert gone.status == "not_found"
    bad = FETCHERS["zoho_recruit"](client, company("zoho_recruit", "cheq"), NOW, set())
    assert bad.status == "not_found"  # a slug must be the whole host


def test_gem_reads_the_publish_date_not_the_last_edit(client):
    from pipeline.links import board_from_url
    from pipeline.verify import verify

    assert board_from_url("https://jobs.gem.com/rootly/4015886007") == ("gem", "rootly")
    c = company("gem", "rootly", "rootly.com").model_copy(update={"ats_linked": True})
    res = FETCHERS["gem"](client, c, NOW, set())
    assert res.status == "ok" and len(res.jobs) == 3
    job = res.jobs[0]
    assert job.id == "gem:rootly:4015886007" and job.title == "Senior Product Engineer"
    assert job.posted_at == datetime(2023, 4, 17, 14, 11, 41, tzinfo=UTC)  # updated in 2026
    assert job.remote == "hybrid" and job.department == "Engineering"
    assert job.locations == ["Toronto, Canada"] and job.description
    assert verify(job, c).verified
    assert FETCHERS["gem"](client, company("gem", "nobody"), NOW, set()).status == "not_found"


def test_amazon_reads_recent_india_jobs(client):
    from pipeline.verify import verify

    now = datetime(2026, 12, 23, 6, tzinfo=UTC)
    c = company("amazon", "amazon", "amazon.jobs").model_copy(update={"ats_linked": True})
    res = FETCHERS["amazon"](client, c, now, set())
    assert res.status == "ok" and len(res.jobs) == 3
    job = res.jobs[0]
    assert job.title.startswith("Software Development Engineer II")
    assert job.posted_at.date().isoformat() == "2026-12-22"
    assert job.locations == ["Bengaluru, India"] and job.description
    assert str(job.apply_url).startswith("https://www.amazon.jobs/en/jobs/")
    assert verify(job, c).verified


def test_eightfold_reads_text_only_for_new_tech_jobs(client, fake_ats):
    from pipeline.verify import verify

    now = datetime(2026, 12, 23, 6, tzinfo=UTC)
    host = "paypal.eightfold.ai"
    c = company("eightfold", host, "paypal.com").model_copy(update={"ats_linked": True})
    res = FETCHERS["eightfold"](client, c, now, set())
    assert res.status == "ok" and len(res.jobs) == 3
    job = res.jobs[0]
    assert job.title == "Software Engineer" and job.description
    assert job.posted_at == datetime.fromtimestamp(1797897600, UTC)
    assert job.locations == ["Chennai, Tamil Nadu, India"]
    assert verify(job, c).verified
    assert sum("position_details" in u for u in fake_ats.calls) == 2  # not the security intern
    fake_ats.calls.clear()
    FETCHERS["eightfold"](client, c, now, {j.id for j in res.jobs})
    assert not any("position_details" in u for u in fake_ats.calls)
    nobody = company("eightfold", "nobody.eightfold.ai")
    assert FETCHERS["eightfold"](client, nobody, now, set()).status == "not_found"


def test_kula_reads_jobs_and_their_long_texts_from_one_page(client, fake_ats):
    from pipeline.verify import verify

    now = datetime(2026, 12, 23, 12, tzinfo=UTC)
    c = company("kula", "cashfree", "cashfree.com").model_copy(update={"ats_linked": True})
    res = FETCHERS["kula"](client, c, now, set())
    assert res.status == "ok" and len(res.jobs) == 3
    assert res.company_name == "Cashfree Payments India Private Limited"
    first, second, intern = res.jobs
    assert first.posted_at == datetime(2026, 12, 22, 12, 14, 12, tzinfo=UTC)
    assert "Bengaluru, Karnataka, India" in second.locations and second.remote == "onsite"
    # the text sits in its own row, cut at its length in bytes: no other row leaks into it
    assert all(j.description and "$L1d" not in j.full_text for j in res.jobs)
    assert intern.type == "internship"
    assert str(first.apply_url).startswith("https://careers.kula.ai/cashfree/")
    assert verify(first, c).verified
    assert sum("robots" not in u for u in fake_ats.calls) == 1
    assert FETCHERS["kula"](client, company("kula", "nobody"), now, set()).status == "not_found"


def test_kula_page_without_data_is_an_error_not_an_empty_board(client, monkeypatch):
    from pipeline.http import Fetched

    monkeypatch.setattr(client, "get", lambda url: Fetched(url, 200, "<html>changed</html>"))
    assert FETCHERS["kula"](client, company("kula", "cashfree"), NOW, set()).status == "error"


def test_oracle_reads_india_jobs_and_text_once_for_tech(client, fake_ats):
    from pipeline.links import board_url, boards_in
    from pipeline.verify import verify

    now = datetime(2026, 12, 23, 12, 30, tzinfo=UTC)
    slug = "eeho.fa.us2.oraclecloud.com/CX_45001"
    c = company("oracle", slug, "oracle.com").model_copy(update={"ats_linked": True})
    res = FETCHERS["oracle"](client, c, now, set())
    assert res.status == "ok" and len(res.jobs) == 3
    sre = res.jobs[1]
    assert "HYDERABAD, TELANGANA, India" in sre.locations
    assert sre.posted_at == datetime(2026, 12, 23, 12, tzinfo=UTC)  # a day, no time
    assert sre.description and res.jobs[2].description is None  # accounting: text not asked
    assert verify(sre, c).verified
    assert boards_in(str(sre.apply_url)) == {("oracle", slug): 1}
    assert board_url(c).startswith("https://eeho.fa.us2.oraclecloud.com/hcmUI/")
    fake_ats.calls.clear()
    FETCHERS["oracle"](client, c, now, {j.id for j in res.jobs})
    assert not any("Details" in u for u in fake_ats.calls)
    later = datetime(2027, 2, 23, tzinfo=UTC)
    assert FETCHERS["oracle"](client, c, later, set()).status == "empty"  # older than a month
    nobody = company("oracle", "none.fa.ocs.oraclecloud.com/CX_1")
    assert FETCHERS["oracle"](client, nobody, now, set()).status == "not_found"


def test_a_very_long_oracle_site_is_searched_for_tech_jobs(client, monkeypatch):
    from pipeline.fetchers import oracle

    def row(jid, title, day):
        place = {"PrimaryLocation": "Mumbai, India", "PrimaryLocationCountry": "IN"}
        return {"Id": jid, "Title": title, "PostedDate": day, **place}

    def search(_client, _slug, page, keyword=""):
        if keyword:
            return [row("tech", "Software Engineer", "2026-12-01")]
        return [row(f"p{page}", "Sales Manager", f"2026-12-{22 - page}")]

    monkeypatch.setattr(oracle, "_search", search)
    monkeypatch.setattr(oracle, "_text", lambda *a: "About the job")
    monkeypatch.setattr(oracle, "MAX_PAGES", 3)
    now = datetime(2026, 12, 23, 12, tzinfo=UTC)
    res = oracle.fetch(client, company("oracle", "bank.oraclecloud.com/CX"), now, set())
    assert [j.title for j in res.jobs] == ["Sales Manager"] * 3 + ["Software Engineer"]
    assert res.read_back_to == datetime(2026, 12, 20, 12, tzinfo=UTC)


def test_eightfold_places():
    from pipeline.fetchers.eightfold import _place

    assert _place("IN-Bangalore (3811)") == "Bangalore, India"
    assert _place("Bangalore,IND") == "Bangalore, India"
    assert _place("India, Telangana, Hyderabad") == "Hyderabad, Telangana, India"


def test_teamtailor_feed(client):
    now = datetime(2026, 12, 23, 12, tzinfo=UTC)
    res = FETCHERS["teamtailor"](client, company("teamtailor", "career"), now, set())
    assert res.status == "ok" and len(res.jobs) == 3 and res.company_name == "Teamtailor"
    job = res.jobs[0]
    assert job.id == "teamtailor:career:8909987" and job.title == "Senior Designer"
    assert job.locations == ["Stockholm, Sweden"] and job.remote == "hybrid"
    assert job.posted_at == datetime(2026, 12, 18, 9, 7, 1, tzinfo=UTC) and job.description
    nobody = company("teamtailor", "nobody")
    assert FETCHERS["teamtailor"](client, nobody, now, set()).status == "not_found"


def test_phenom_reads_recent_india_jobs_and_text_only_for_new_tech_jobs(client, fake_ats):
    from pipeline.verify import verify

    now = datetime(2026, 12, 23, 18, tzinfo=UTC)
    host = "careers.adobe.com"
    c = company("phenom", host, "adobe.com").model_copy(update={"ats_linked": True})
    res = FETCHERS["phenom"](client, c, now, set())
    assert res.status == "ok" and len(res.jobs) == 2  # the September job is too old
    sales, job = res.jobs
    assert job.title == "Forward Deployed Engineer" and job.description
    assert sales.description is None
    assert job.posted_at == datetime(2026, 12, 21, 12, tzinfo=UTC)  # a day, no time given
    assert job.locations == ["Bangalore, Karnātaka, India"]
    assert str(job.apply_url) == f"https://{host}/us/en/job/ADOBUSR174269EXTERNALENUS"
    assert verify(job, c).verified
    assert sum(u.endswith("#details") for u in fake_ats.calls) == 1
    fake_ats.calls.clear()
    FETCHERS["phenom"](client, c, now, {j.id for j in res.jobs})
    assert not any(u.endswith("#details") for u in fake_ats.calls)
    nobody = company("phenom", "careers.nobody.com")
    assert FETCHERS["phenom"](client, nobody, now, set()).status == "not_found"
