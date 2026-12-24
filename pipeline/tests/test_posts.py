"""Hiring posts. Post texts are written for these tests in the shapes people use; API
answers follow each API's documented shape (docs/hiring-posts.md)."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest

from pipeline.http import PoliteClient
from pipeline.posts import run, sources
from pipeline.posts.budget import Budget
from pipeline.posts.dates import date_in_url
from pipeline.posts.model import RawPost
from pipeline.posts.queries import build, load_config, with_profile
from pipeline.posts.read import read, roles_in
from pipeline.profile import Profile

NOW = datetime(2026, 12, 22, 12, tzinfo=UTC)


def li_url(when: datetime, slug: str = "asha_hiring") -> str:
    return f"https://www.linkedin.com/posts/{slug}-activity-{int(when.timestamp() * 1000) << 22}-aB"


def x_url(when: datetime, who: str = "asha") -> str:
    n = (int(when.timestamp() * 1000) - 1288834974657) << 22
    return f"https://x.com/{who}/status/{n}"


def li(text: str, hours: float = 5, **kw) -> RawPost:
    url = li_url(NOW - timedelta(hours=hours))
    return RawPost(site="linkedin", via="tavily", url=url, text=text, **kw)


def hn(text: str, days: float = 3) -> RawPost:
    url = "https://news.ycombinator.com/item?id=1"
    when = NOW - timedelta(days=days)
    return RawPost(site="hn", via="hn", url=url, text=text, posted_at=when)


def test_dates_are_read_from_linkedin_and_x_addresses():
    when = datetime(2026, 12, 21, 9, 30, tzinfo=UTC)
    assert date_in_url(li_url(when)) == when
    assert date_in_url(x_url(when)) == when
    # A real, public X post id: @jack's first post is older than X's numbering, so use the
    # documented example from X's own docs (1460323737035677698, 15 Nov 2021).
    assert date_in_url("https://x.com/a/status/1460323737035677698").date().isoformat() == (
        "2021-11-15"
    )
    assert date_in_url("https://www.linkedin.com/in/asha") is None


def test_linkedin_post_becomes_a_row():
    post, _ = read(
        li(
            "We're hiring! Kitepay is hiring a Founding Engineer in Bengaluru. "
            "Python, React. DM me or write to asha@kitepay.in, +91 98765 43210"
        ),
        NOW,
    )
    assert (post.role, post.company, post.place) == ("Founding Engineer", "Kitepay", "Bengaluru")
    assert post.skills[:1] == ["Python"] and post.level == "open"
    assert "asha@" not in post.model_dump_json() and "98765" not in post.model_dump_json()


def test_hacker_news_header():
    post, _ = read(
        hn(
            "Tidewell (YC S24) | Senior Backend Engineer, Full-Stack Engineer | REMOTE (Worldwide)"
            " | Full-time | $90k<p>We build tide models for ports."
        ),
        NOW,
    )
    assert (post.company, post.role, post.more_roles) == ("Tidewell", "Full-Stack Engineer", 1)
    assert post.remote and post.remote_open and post.level == "open"


@pytest.mark.parametrize(
    ("raw", "why"),
    [
        (li("Hiring managers, I am looking for a backend engineer role in Pune"), "job seeker"),
        (li("#OpenToWork Full stack developer, Hyderabad. Is anyone hiring?"), "job seeker"),
        (li("We are hiring a Java developer for our client in Pune. C2C"), "agency"),
        (li("ABC Staffing is hiring software engineers in India"), "agency"),
        (li("We're hiring a data engineer intern, India. Registration fee 500"), "asks for money"),
        (li("We're hiring a frontend engineer intern, remote, unpaid"), "unpaid"),
        (li("Great week shipping our new backend engineer tools"), "not a hiring post"),
        (li("We're hiring! Great people wanted in Pune"), "no role we cover"),
        (li("Citi is hiring a data analyst, Pune. Follow me for more jobs"), "job ad passed on"),
        (li("We are hiring! Software Engineer, Pune. Join our Telegram group"), "job ad passed on"),
        (li("We're hiring a founding engineer in San Francisco"), "outside India"),
        (li("We're hiring a backend engineer. Remote (US only)"), "another region only"),
        (li("We're hiring a software engineer, India", hours=24 * 20), "too old"),
        (hn("Acme | Software Engineer | London, UK | ONSITE"), "outside India"),
        (hn("Acme | Software Engineer | Remote (US/Canada)"), "another region only"),
        (hn("Acme | AI Engineer | REMOTE | Hiring GMT-8 to GMT+2 | pay"), "another region only"),
        (hn("Acme | AI Engineer | REMOTE (Worldwide: US / Europe / UK)"), "another region only"),
    ],
)
def test_dropped(raw, why):
    assert read(raw, NOW) == (None, why)


def test_recorded_thread():
    """Eight posts of the December 2026 thread, recorded live on 2026-12-22."""
    path = Path(__file__).parent / "fixtures" / "posts" / "hn_who_is_hiring.json"
    got = {}
    for c in json.loads(path.read_text(encoding="utf-8"))["children"]:
        when = datetime.fromtimestamp(c["created_at_i"], tz=UTC)
        raw = RawPost(site="hn", via="hn", url="u", text=c["text"], posted_at=when)
        post, why = read(raw, NOW)
        name = c["text"].split("|")[0].split("(")[0].strip()[:20]
        got[name] = (post.role, post.level, post.remote_open) if post else why
    assert got["FUTO"] == ("Mobile Developer", "open", True)
    assert got["InterviewSparrow"] == ("Staff Software Engineer", "senior", True)
    assert got["Enveritas"] == ("Backend Software Engineer", "open", True)
    assert got["Oscilar.com"][2] is True  # "... UK/India"
    assert got["PostHog"] == "another region only"  # "Hiring GMT-8 to GMT+2"
    assert got["OpenRent"] == got["Hand"] == "outside India"  # part remote, "potentially"
    assert got["Clio"] == "another region only"


@pytest.mark.parametrize(
    ("slug", "company"),
    [
        ("asha_citi-is-hiring-role-software-engineer", "Citi"),
        ("asha_software-engineer-backend-at-quickhyre", "Quickhyre"),
        ("asha_we-is-hiring", None),
        ("asha_founding-engineer", None),
    ],
)
def test_company_from_the_link(slug, company):
    raw = li("Hiring: Software Engineer, India. Apply below.")
    raw.url = li_url(NOW - timedelta(hours=1), slug)
    assert read(raw, NOW)[0].company == company


def test_service_firms_are_dropped():
    for name in ("Sadhana IT Solutions", "Infosys", "Acme Consulting"):
        assert read(li(f"{name} is hiring a Software Engineer in Pune"), NOW)[1] == (
            "service company"
        )


def test_closed_posts_are_dropped():
    text = "Acme | Software Engineer | Remote (Worldwide)<p>This position has been filled."
    assert read(hn(text), NOW) == (None, "closed")


def test_undated_posts_are_dropped():
    raw = li("We're hiring a software engineer in Pune")
    raw.url = "https://www.linkedin.com/posts/asha_hiring"
    assert read(raw, NOW) == (None, "no date")


@pytest.mark.parametrize(
    "where", ["Remote (US or India)", "Remote worldwide", "REMOTE - Global", "Bangalore, India"]
)
def test_open_to_india_is_kept(where):
    assert read(hn(f"Acme | Software Engineer | {where} | Full-time"), NOW)[0]


def test_levels():
    level = lambda t: read(li(t), NOW)[0].level  # noqa: E731
    assert level("We're hiring software engineer interns in Pune") == "fresher"
    assert level("Hiring freshers, 2026 batch: SDE 1, Hyderabad") == "fresher"
    assert level("We're hiring a Staff Software Engineer in Pune") == "senior"
    assert level("We're hiring a Backend Engineer in Pune, 5+ years of experience") == "senior"


def test_roles_are_tidied():
    assert roles_in("SOFTWARE ENGINEERS, sr. ml engineer and a founder’s office intern") == [
        "Software Engineer",
        "Senior ML Engineer",
        "Founder's Office Intern",
    ]
    assert roles_in("our engineers love go") == []


# ---------- sources ----------


def answer(handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_tavily_keeps_only_single_posts():
    sent = {}

    def handler(req):
        sent.update(json.loads(req.content), auth=req.headers["authorization"])
        rows = [
            {"url": li_url(NOW), "title": "Asha on LinkedIn", "content": "We're hiring"},
            {"url": "https://www.linkedin.com/in/asha", "title": "Asha", "content": "Hiring"},
            {"url": "https://www.linkedin.com/jobs/view/1", "title": "Job", "content": "Hiring"},
            {"url": x_url(NOW), "title": "Asha on X", "content": "hiring"},
        ]
        return httpx.Response(200, json={"results": rows})

    q = build(load_config())[0]
    got = sources.tavily(answer(handler), "k", q)
    assert [p.site for p in got] == ["linkedin", "x"]
    assert sent["auth"] == "Bearer k" and sent["search_depth"] == "basic"
    assert sent["include_domains"] == ["linkedin.com"]


def test_refused_key_is_reported_without_the_key():
    with pytest.raises(sources.SourceError) as e:
        sources.tavily(answer(lambda _: httpx.Response(401)), "secret-key", build(load_config())[0])
    assert str(e.value) == "Tavily: key refused (HTTP 401)"


def test_reddit_uses_the_official_api():
    calls = []
    listing = {
        "data": {
            "children": [
                {
                    "data": {
                        "title": "Backend Engineer at Kitepay, Pune",
                        "link_flair_text": "Hiring",
                        "selftext": "Join our team.",
                        "permalink": "/r/indiandevs/comments/a/b/",
                        "created_utc": (NOW - timedelta(hours=4)).timestamp(),
                    }
                },
                {"data": {"title": "gone", "removed_by_category": "moderator"}},
            ]
        }
    }

    def handler(req):
        calls.append((req.method, req.url.host, req.url.path))
        if req.method == "POST":
            return httpx.Response(200, json={"access_token": "t"})
        return (
            httpx.Response(404)
            if "/private/" in req.url.path
            else httpx.Response(200, json=listing)
        )

    got = sources.reddit(answer(handler), "id", "secret", ["indiandevs", "private"])
    assert calls[0] == ("POST", "www.reddit.com", "/api/v1/access_token")
    assert calls[1] == ("GET", "oauth.reddit.com", "/r/indiandevs/new")
    assert len(got) == 1 and read(got[0], NOW)[0].role == "Backend Engineer"


# ---------- budget and the run ----------


def test_budget_caps_run_day_and_month(tmp_path):
    caps = {"tavily": {"month": 5, "day": 3, "run": 2}}
    path = tmp_path / "s.json"

    def one_run(now):
        b = Budget.load(path, caps)
        n = sum(b.spend("tavily", now) for _ in range(10))
        b.save(path)
        return n

    assert [one_run(NOW) for _ in range(3)] == [2, 1, 0]
    assert one_run(NOW + timedelta(days=1)) == 2
    assert one_run(NOW + timedelta(days=2)) == 0  # month cap
    assert one_run(datetime(2027, 1, 1, tzinfo=UTC)) == 2  # new month


def test_shipped_budget_stays_inside_the_free_limits():
    b = load_config()["budget"]
    assert b["tavily"]["month"] <= 1000 and b["tavily"]["day"] * 31 <= 1000
    assert b["exa"]["month"] * 0.007 <= 10  # dollars, at $7 per 1,000 searches


def test_a_damaged_budget_file_stops_the_run(tmp_path):
    path = tmp_path / "s.json"
    path.write_text("{broken")
    with pytest.raises(ValueError):
        Budget.load(path, {})


def test_queries_cover_every_role_and_both_sites():
    config = load_config() | {"sites": ["linkedin", "x"]}
    qs = build(config)
    assert {q.site for q in qs} == {"linkedin", "x"}
    assert all(any(r in q.text for q in qs) for r in config["roles"] + config["cities"])
    assert max(len(q.text) for q in qs) < 400  # Tavily's limit
    p = Profile(roles={"primary": ["Rust Engineer"]}, locations={"preferred": ["Chennai"]})
    mine = with_profile(config, p)
    assert mine["roles"][0] == "Rust Engineer" and "founding engineer" in mine["roles"]
    assert mine["cities"][:2] == ["India", "Chennai"] and "Pune" in mine["cities"]
    assert "product designer" in mine["roles"]  # the other readers' roles stay


def hn_api(req: httpx.Request) -> httpx.Response:
    if req.url.path == "/robots.txt":
        return httpx.Response(404)
    if "items" in req.url.path:
        kids = [
            {
                "id": 11,
                "text": "Acme | Software Engineer | Remote (Worldwide)",
                "created_at_i": int(NOW.timestamp()) - 86400 * 20,
            },
            {"id": 12, "text": None, "created_at_i": 0},
        ]
        return httpx.Response(200, json={"children": kids})
    if req.url.params["tags"] == "job":
        hit = {
            "objectID": "21",
            "title": "Kitepay (YC W26) Is Hiring a Founding Engineer in Bengaluru",
            "created_at_i": int(NOW.timestamp()) - 86400,
        }
        return httpx.Response(200, json={"hits": [hit]})
    titles = ["Ask HN: Who wants to be hired?", "Ask HN: Who is hiring? (December 2026)"]
    return httpx.Response(200, json={"hits": [{"title": t, "objectID": "9"} for t in titles]})


def test_run_without_keys_uses_hacker_news_only(tmp_path):
    client = PoliteClient("t", transport=httpx.MockTransport(hn_api), sleep=lambda _: None)
    never = answer(lambda req: pytest.fail(f"asked {req.url}"))
    config = load_config()
    budget = Budget.load(tmp_path / "none", config["budget"])
    raws, report = run.collect(client, never, run.Keys(), config, budget, NOW)
    rows = run.assemble(raws, [], NOW, report)
    assert [(p.company, p.role) for p, _ in rows] == [
        ("Kitepay", "Founding Engineer"),
        ("Acme", "Software Engineer"),
    ]
    assert report.status == {"hn": "ok", "reddit": "no key", "tavily": "no key", "exa": "no key"}
    assert budget.used == {}

    run.write(tmp_path / "posts.json", rows, report, NOW)
    assert [p.id for p, _ in run.load(tmp_path / "posts.json")] == [p.id for p, _ in rows]


def test_exa_stays_off_until_display_is_allowed(tmp_path):
    client = PoliteClient("t", transport=httpx.MockTransport(hn_api), sleep=lambda _: None)
    never = answer(lambda req: pytest.fail(f"asked {req.url}"))
    config = load_config()
    budget = Budget.load(tmp_path / "none", config["budget"])
    _, report = run.collect(client, never, run.Keys(exa="k"), config, budget, NOW)
    assert report.status["exa"].startswith("off")


@pytest.mark.parametrize(
    ("utc", "searches"),
    [("02:29", 0), ("02:30", 8), ("12:00", 8), ("17:29", 8), ("17:30", 0), ("21:00", 0)],
)
def test_searches_are_spent_only_in_the_hours_set(tmp_path, utc, searches):
    now = datetime.fromisoformat(f"2026-12-22T{utc}:00+00:00")
    client = PoliteClient("t", transport=httpx.MockTransport(hn_api), sleep=lambda _: None)
    asked = []

    def tavily(req):
        asked.append(req.url.host)
        return httpx.Response(200, json={"results": []})

    config = load_config() | {"search_hours": {"from": 8, "until": 23}}
    budget = Budget.load(tmp_path / "none", config["budget"])
    _, report = run.collect(client, answer(tavily), run.Keys(tavily="k"), config, budget, now)
    assert len(asked) == searches
    assert report.status["hn"] == "ok"  # free sources run all day
    assert report.status["tavily"] == "ok" if searches else "resting" in report.status["tavily"]
    assert bool(budget.used) == bool(searches)


def test_four_runs_a_day_use_the_daily_searches():
    """GitHub starts about 4 runs a day (docs/deploy.md), at any hour."""
    c = load_config()
    assert 4 * c["budget"]["tavily"]["run"] >= c["budget"]["tavily"]["day"]
    assert run.search_time(c, NOW.replace(hour=22))


def test_search_finds_are_carried_over_and_deduped():
    text = "Kitepay is hiring a Founding Engineer in Bengaluru"
    first = run.assemble([li(text)], [], NOW, run.Report(status={"hn": "ok"}))
    later = NOW + timedelta(hours=1)
    shared = RawPost(site="x", via="tavily", url=x_url(NOW), text=text)
    report = run.Report(status={"hn": "ok"})
    rows = run.assemble([li(text), shared], first, later, report)
    assert len(rows) == 1 and report.dropped["duplicate"] == 2
    gone = run.assemble([], rows, NOW + timedelta(days=16), run.Report(status={"hn": "ok"}))
    assert gone == []


def test_newer_rules_apply_to_posts_found_earlier():
    ok = run.Report(status={"hn": "ok"})
    rows = run.assemble([li("We're hiring a Software Engineer in Pune")], [], NOW, ok)
    rows[0][0].company = "Sadhana IT Solutions"
    assert run.assemble([], rows, NOW, ok) == []


def test_hacker_news_posts_survive_one_failed_run():
    rows = run.assemble(
        [hn("Acme | Software Engineer | Pune")], [], NOW, run.Report(status={"hn": "ok"})
    )
    assert run.assemble([], rows, NOW, run.Report(status={"hn": "Hacker News: HTTP 503"}))
    assert not run.assemble([], rows, NOW, run.Report(status={"hn": "ok"}))


@pytest.mark.parametrize(
    ("text", "by"),
    [
        ("We're hiring a founding engineer in Pune. DM me with your GitHub.", "hirer"),
        ("I'm hiring a backend engineer for my team at Kitepay, Bengaluru.", "hirer"),
        ("My team at Google is hiring a software engineer in Bengaluru.", "hirer"),
        ("Google is hiring Software Engineer in Bengaluru! Apply link in comments.", "shared"),
        ("Kitepay is hiring a backend engineer, Pune. Great team!", "shared"),
    ],
)
def test_who_wrote_the_post(text, by):
    post, why = read(li(text), NOW)
    assert post, why
    assert post.by == by


def test_posts_saved_before_are_judged_by_their_address(tmp_path):
    rows = []
    for n, slug in enumerate(("asha_we-are-hiring-ai-engineer", "ravi_citi-is-hiring-sde")):
        url = li_url(NOW - timedelta(hours=n + 1), slug)
        post, fp = read(
            RawPost(
                site="linkedin", via="tavily", url=url, text=f"We're hiring! AI Engineer {n}, Pune"
            ),
            NOW,
        )  # noqa: E501
        rows.append(post.model_dump(mode="json", exclude={"by"}) | {"fp": fp})
    path = tmp_path / "posts.json"
    path.write_text(json.dumps({"posts": rows}), encoding="utf-8")
    assert [p.by for p, _ in run.load(path)] == ["hirer", "shared"]


def test_linkedin_searches_ask_for_the_last_day():
    assert {(q.site, q.days) for q in build(load_config())} == {("linkedin", 1)}


def test_an_empty_last_day_search_is_followed_by_the_last_week(tmp_path):
    ranges = []

    def handler(req: httpx.Request) -> httpx.Response:
        ranges.append(json.loads(req.content)["time_range"])
        return httpx.Response(200, json={"results": []})

    config = load_config()
    client = PoliteClient("JobScoop/test", transport=httpx.MockTransport(hn_api))
    budget = Budget.load(tmp_path / "none", config["budget"])
    _, report = run.collect(client, answer(handler), run.Keys(tavily="k"), config, budget, NOW)
    assert ranges == ["day"] + ["week"] * 7 and not any(s["found"] for s in report.searches)


@pytest.mark.parametrize(
    ("text", "role", "key"),
    [
        (
            "We're hiring a Growth Marketing Associate in Mumbai",
            "Growth Marketing Associate",
            "gtm",
        ),
        ("I'm looking for a product designer to join us, Pune", "Product Designer", "creative"),
        (
            "We're hiring an Associate Product Manager, Pune",
            "Associate Product Manager",
            "product_manager",
        ),
        ("Our startup is hiring HR interns in Delhi", "HR Intern", None),
        ("We're hiring for our Founder's Office, Gurgaon", "Founder's Office", "founders_office"),
        ("We're hiring an Operations Associate, Hyderabad", "Operations Associate", None),
        (
            "We're hiring a backend engineer and a content writer, Pune",
            "Backend Engineer",
            "backend",
        ),
    ],
)
def test_roles_outside_software(text, role, key):
    post, why = read(li(text), NOW)
    assert post, why
    assert post.role == role and (key in post.keys if key else True)


def test_ad_pages_and_unsearched_sites_leave_the_list():
    when = NOW - timedelta(hours=3)
    urls = [
        li_url(when, "fresheroffcampus-o_iqvia"),
        li_url(when, "asha_we-are-hiring"),
        x_url(when),
    ]
    rows = []
    for n, url in enumerate(urls):
        text = f"We're hiring a software engineer, Pune {n}"
        post, fp = read(li(text), NOW)
        site = "x" if "x.com" in url else "linkedin"
        rows.append((post.model_copy(update={"url": url, "site": site, "id": str(n)}), fp))
    got = run.assemble([], rows, NOW, run.Report(status={"hn": "ok"}), ["linkedin"])
    assert [p.url for p, _ in got] == [urls[1]]


def test_a_company_page_posting_its_own_job_is_the_hirer():
    url = li_url(NOW - timedelta(hours=2), "kitepayindia_hiring-softwareengineer")
    text = "Kitepay is hiring a Data Analyst, Pune"
    raw = RawPost(site="linkedin", via="tavily", url=url, text=text)
    assert read(raw, NOW)[0].by == "hirer"


def test_serial_sharers_leave_and_old_names_are_tidied(tmp_path):
    rows = []
    for n, slug in enumerate(["ravi-k_acme-is-hiring"] * 3 + ["mina_kitepay-careers-update"]):
        text = f"Company{n} is hiring a Data Analyst in Pune {n}"
        raw = li(text, hours=n + 1)
        post, fp = read(
            raw.model_copy(update={"url": li_url(NOW - timedelta(hours=n + 1), slug)}), NOW
        )
        rows.append((post, fp))
    rows[-1][0].company = "Hyderabad. RIDDHI"
    report = run.Report(status={"hn": "ok"})
    got = run.assemble([], rows, NOW, report)
    assert [p.company for p, _ in got] == ["RIDDHI"]
    # Remembered: one more post by the same person at the next run is not shown either.
    run.write(tmp_path / "posts.json", got, report, NOW)
    text = (tmp_path / "posts.json").read_text()
    later = run.Report(status={"hn": "ok"}, serial=run.load_serial(tmp_path / "posts.json"))
    assert len(report.serial) == 1 and "ravi" not in text
    assert run.assemble([], [rows[0]], NOW + timedelta(hours=6), later) == []


def test_a_wide_range_of_hours_and_new_grads_are_kept():
    post, _ = read(hn("Acme | AI Engineer | REMOTE | UTC-3 to UTC+8"), NOW)
    assert post and post.remote
    post, _ = read(hn("Acme | REMOTE (Worldwide) | New grads + Principal Engineers"), NOW)
    assert post.level == "fresher"


@pytest.mark.parametrize(
    "text",
    [
        "Acme | AI Engineer | REMOTE (UTC+8 to UTC-3)",
        "Acme | AI Engineer | Remote worldwide: we are async-first and hire in every country",
        "Acme | Backend Engineer | Remote (Worldwide)<p>We build volunteer management software",
    ],
)
def test_posts_open_to_india_stay(text):
    post, why = read(hn(text), NOW)
    assert post, why


def test_words_that_only_look_like_something_else():
    post, _ = read(
        hn("Acme | Staff Engineer, Principal Engineer | Remote (Global) | no interns"), NOW
    )
    assert post.level == "senior"
    text = "We are hiring backend engineers, Pune. We bring sales leads to business partners"
    assert roles_in(text) == ["Backend Engineer"]
    url = li_url(NOW - timedelta(hours=2), "jobin-thomas_im-hiring")
    raw = RawPost(site="linkedin", via="tavily", url=url, text="I'm hiring a data analyst, Pune")
    assert read(raw, NOW)[0].by == "hirer"
    assert (
        read(hn("Acme | AI Engineer | REMOTE (GMT+8 to GMT+12)"), NOW)[1] == "another region only"
    )
