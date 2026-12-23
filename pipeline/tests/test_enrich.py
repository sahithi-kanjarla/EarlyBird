from datetime import UTC, datetime, timedelta

from pipeline.company_type import classify, is_famous
from pipeline.enrich import company_row, domains_in, job_facts, min_years, skills_in
from pipeline.models import Company, Job

NOW = datetime(2026, 12, 21, tzinfo=UTC)


def job(title="Backend Engineer", description="", kind="full_time", cid="acme.dev") -> Job:
    return Job(
        id=f"ashby:acme:{abs(hash(title + description))}",
        company_id=cid,
        title=title,
        type=kind,
        apply_url="https://jobs.ashbyhq.com/acme/1",
        description=description,
        first_seen_at=NOW,
        last_seen_at=NOW,
        source="ashby",
    )


def test_skills_and_domains():
    text = "We build RAG pipelines with Python, FastAPI and Postgres on AWS. Not Java Script."
    assert skills_in(text) == ["Python", "PostgreSQL", "FastAPI", "AWS", "RAG"]
    assert skills_in("JavaScript and Java") == ["Java", "JavaScript"]
    assert domains_in("An AI-native platform for insurance claims processing") == [
        "ai",
        "insurtech",
    ]


def test_min_years():
    assert min_years("You have 3+ years of experience with Go") == 3
    assert min_years("Experience: 2-4 years") == 2
    assert min_years("at least 5 years building systems, or 2+ years in a startup") == 2
    assert min_years("Founded in 2014, we have 120 years of combined experience") is None
    assert min_years("Freshers welcome!") == 0
    assert min_years("A great team") is None
    assert min_years("Started 3+ years ago. You have 5+ years of experience") == 5
    assert min_years("Grew 10x over the past 2-3 years") is None


def test_job_facts_new_grad_default():
    facts = job_facts(job("Software Engineer, New Grad", kind="new_grad"))
    assert facts.exp_min == 0
    assert facts.as_row() == {"skills": [], "domains": [], "exp_min": 0}
    assert "exp_min" not in job_facts(job()).as_row()


def company(name="Acme", cid="acme.dev", sources=()):
    return Company(id=cid, name=name, sources=list(sources))


def test_classify_hand_list_and_signals():
    assert classify(company("Infosys Limited", "infosys.com"), []).type == "service"
    assert classify(company("TCS", "tcs.com"), []).type == "service"
    svc = classify(
        company("Nimbus Infotech"),
        ["Work on client projects for our Fortune 500 clients from our offshore delivery center."],
    )
    assert svc.type == "service" and "name sounds like a services firm" in svc.reason
    prod = classify(company(), ["Our platform is used by 2M users. We are backed by Accel."])
    assert prod.type == "product"
    assert classify(company(sources=["yc:Winter 2024"]), []).type == "product"
    assert classify(company("GeekSoft Consulting", "geeksoft.com"), []).type == "service"
    assert classify(company(), ["We are hiring."]).type == "unknown"
    # mixed signals stay unknown
    assert classify(company(), ["Our platform serves our clients"]).type == "unknown"


def test_famous():
    assert is_famous(company("Stripe", "stripe.com"))
    assert not is_famous(company("Kitepay", "kitepay.in"))


def test_company_row():
    c = Company(
        id="acme.dev",
        name="Acme",
        stage="Early",
        team_size=9,
        location="Bengaluru, India",
        sources=["yc:Spring 2026"],
    )
    row = company_row(c, [job(description="An AI-native SaaS for payments")], 12)
    assert row["type"] == "product" and row["type_reason"]
    assert row["domains"] == ["ai", "fintech"]
    assert row["open_roles"] == 12 and row["yc"] == "Spring 2026" and row["team_size"] == 9
    assert row["location"] == "Bengaluru, India" and "famous" not in row


def test_write_feed_and_index(tmp_path):
    import json

    from pipeline.jobs import write_feed, write_index

    c = company()
    jobs = [job("Software Engineer, New Grad", "Python and RAG for fintech payments", "new_grad")]
    write_feed(tmp_path / "jobs.json", jobs, {c.id: c}, NOW, {c.id: 40})
    data = json.loads((tmp_path / "jobs.json").read_text())
    row = data["jobs"][0]
    assert row["skills"] == ["Python", "RAG"] and row["domains"] == ["ai", "fintech"]
    assert row["exp_min"] == 0 and "description" not in row
    assert data["companies"][c.id]["open_roles"] == 40
    write_index(tmp_path / "companies_index.json", [c, c])
    assert json.loads((tmp_path / "companies_index.json").read_text()) == [
        ["acme.dev", "Acme", "unknown", ""]
    ]


LONG = "We are a friendly company. " * 60 + "Requirements: 4+ years of experience with Kafka."


def fetched(place="Pune, India", age_days=1, description=LONG):
    from pipeline.fetchers.base import build_job

    return build_job(
        company=company(),
        ats="ashby",
        slug="acme",
        raw_id=1,
        title="Backend Engineer",
        apply_url="https://jobs.ashbyhq.com/acme/1",
        now=NOW,
        locations=[place],
        posted_at=NOW - timedelta(days=age_days),
        description=description,
    )


def test_facts_come_from_the_whole_posting_and_are_kept():
    from pipeline.fetchers.base import BoardResult
    from pipeline.state import State, merge

    st, acme = State(), company()
    us = fetched("Austin, TX")
    assert len(us.description) < 1010 and "Kafka" not in us.description
    merge(st, [(acme, BoardResult("ashby", "acme", "ok", [us]))], NOW)
    saved = State.model_validate_json(st.model_dump_json()).jobs[us.id]
    assert saved.skills == ["Kafka"] and saved.exp_min == 4  # past the 1,000-character cut
    assert "full_text" not in st.model_dump_json()

    # the next list call has no description (Greenhouse): the facts stay
    merge(st, [(acme, BoardResult("ashby", "acme", "ok", [fetched(description=None)]))], NOW)
    assert job_facts(st.jobs[us.id]).as_row()["exp_min"] == 4


def test_recent_jobs_for_india_keep_the_whole_posting():
    assert fetched().description == LONG.strip()
    assert fetched(age_days=20).description == LONG.strip()
    assert len(fetched(age_days=40).description) < 1010
    assert len(fetched("Austin, TX").description) < 1010


def test_recent_india_jobs_without_facts_are_fetched_again_once():
    from pipeline import jobs
    from pipeline.state import BoardState, State

    def saved(place, **kw):
        j = fetched(place, **kw)
        return j.model_copy(update={"id": f"ashby:acme:{place[:3]}{kw}", "full_text": None})

    todo, us, old = saved("Pune"), saved("Austin, TX"), saved("Pune", age_days=40)
    done = saved("Noida").model_copy(update={"skills": []})
    st = State(jobs={j.id: j for j in (todo, us, old, done)})
    assert jobs.unread(st, NOW) == [todo.id]

    # Asked again, still no text: it has none, so it is not asked for every run.
    st.boards["ashby:acme"] = BoardState(last_ok_at=NOW - timedelta(hours=1))
    jobs.settle(st, [todo.id], NOW)
    assert jobs.unread(st, NOW) == [todo.id]  # its board did not answer this time
    st.boards["ashby:acme"].last_ok_at = NOW
    jobs.settle(st, [todo.id], NOW)
    assert jobs.unread(st, NOW) == []


def test_a_company_is_what_its_own_posts_call_it():
    says = ["Acme is a global consulting and technology services firm with 350 people."]
    got = classify(company("Acme Pvt Ltd"), says)
    assert got.type == "service" and got.reason.startswith('calls itself "a global consulting')
    got = classify(company(), ["Acme is the AI platform that agencies and our clients trust."])
    assert got.type == "product"
    # a sentence about a team, or about another company, says nothing
    assert classify(company(), ["Acme is a fast-growing team."]).type == "unknown"
    assert classify(company(), ["Globex is a consulting firm."]).type == "unknown"


def test_one_stray_word_in_many_posts_does_not_make_a_service_firm():
    posts = ["Build things."] * 9 + ["Our clients love our digital agency tools."]
    assert classify(company(), posts).type == "unknown"
    assert classify(company("Razorpay"), posts).type == "product"  # hand-checked


def test_an_agency_is_told_by_posts_for_its_clients():
    from pipeline.company_type import is_agency

    own = "Join our platform team. We process payments on behalf of our clients."
    client = "ABOUT THE ROLE Our client is a deep-tech startup building thermal cameras."
    assert is_agency([client] * 3 + [own] * 4)
    assert is_agency(["This role is for one of our clients"] * 3)
    assert not is_agency([own] * 10)
    assert not is_agency([client, own])  # one odd post proves nothing
    assert not is_agency([client] * 3 + [own] * 20)


def test_agency_by_name_or_list():
    from pipeline.company_type import named_agency
    from pipeline.models import Company

    def named(name: str) -> bool:
        return named_agency(Company(id="a.com", name=name, ats="lever", ats_slug="a"))

    for name in ("RM Staffing B.V.", "Kendrick Recruitment", "C9 Staff", "RemoteStar"):
        assert named(name), name
    for name in ("Recruitee", "Job&Talent", "United Talent Agency", "Staffbase", "Paytm"):
        assert not named(name), name


def test_founder_calls_are_not_jobs():
    from pipeline.jobs import is_founder_call

    assert is_founder_call("AI Co-Founder / Head of Growth (100 % remote) (m/f/d)")
    assert is_founder_call("CEO & Cofounder AI SaaS Insurtech")
    for title in (
        "Chief of Staff to Co-Founder",
        "Executive Assistant (Co-founder Office)",
        "Founder's Office Intern",
        "Founding Engineer",
    ):
        assert not is_founder_call(title), title


def test_years_from_the_posts_own_experience_line():
    from pipeline.enrich import min_years

    asks = {
        "Team: Business\nExperience: 3–6 years\nYou led 1+ years of work": 3,
        "- Experience -2 to 4\nStrong C#": 2,
        "Years of Experience - 2 to 4": 2,
        "Experience Required: 1 year": 1,
        "Freshers or candidates with 1-4 years of experience in sales": 0,
        "Experience: Fresher to 1 year": 0,
        "Experience: 12 LPA max": None,
        "4+ years of software experience. 3+ years with Java. 1+ years of React.": 4,
        "An engineer with 3–5 years of experience, at least 2 years on LLMs": 3,
        "Degree with 3+ years of experience or 6+ years without one": 3,
        "Acme has 15+ years of experience in payments. You bring 2+ years of Go.": 2,
        "12 to 15 years in engineering, including 3+ years managing": 12,
        "1.5+ years of development experience": 1,
        "User experience: 3 pillars of design": None,
    }
    for text, years in asks.items():
        assert min_years(text) == years, text


def test_hints_for_posts_that_give_no_years():
    from pipeline.enrich import hints

    assert hints(job(description="We are seeking an experienced UniData engineer.")) == {
        "seasoned": True
    }
    assert hints(job(description="Looking for MBA graduates to join us.")) == {"mba": True}
    assert hints(job(description="For 2026 B.Tech or MBA graduates.")) == {}
    assert hints(job(description="Work with experienced engineers.")) == {}


def test_a_kept_posting_is_read_again_for_the_years():
    stale = job(description="Experience: 3-6 years")
    stale.skills, stale.exp_min = ["Python"], 1
    assert job_facts(stale).exp_min == 3
    stale.description = "Experience: 3-6 years ..."  # cut short: what was read then stands
    assert job_facts(stale).exp_min == 1
