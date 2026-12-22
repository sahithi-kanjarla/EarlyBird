from datetime import UTC, datetime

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
