"""Resume tailoring on the fictional example profile (profile.example/).

The PRD's "done when": for two very different JDs the resume picks different projects,
stays one page, invents nothing, and lists gaps."""

from __future__ import annotations

import json
import re
from pathlib import Path

import httpx
import pytest

from pipeline.config import ROOT
from pipeline.llm import LLM, Provider
from pipeline.rules import load_rules
from pipeline.tailor import checks, fit, latex, select
from pipeline.tailor.bank import Achievement, Bank, Entry
from pipeline.tailor.compile import find_engine
from pipeline.tailor.fulljd import parse_ashby, parse_greenhouse, parse_lever
from pipeline.tailor.letters import LINKEDIN_LIMIT, find_hook
from pipeline.tailor.run import Inputs, Job, load_inputs, tailor

FIX = Path(__file__).parent / "fixtures" / "tailor"
INPUTS = load_inputs(ROOT / "profile.example")


def job(name: str, title: str) -> Job:
    return Job(title, "Examplecorp", (FIX / name).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def web():
    return tailor(job("jd_web.txt", "Frontend Developer"), INPUTS, compile_pdf=False)


@pytest.fixture(scope="module")
def ai():
    return tailor(job("jd_ai.txt", "AI Engineer, LLM Applications"), INPUTS, compile_pdf=False)


def titles(r) -> list[str]:
    return [p.entry.title for p in r.tailored.projects]


def test_two_jobs_pick_different_projects(web, ai):
    assert titles(web)[0] == "ShopFront" and "AskDocs" not in titles(web)
    assert titles(ai)[0] in {"AskDocs", "EvalKit"} and "ShopFront" not in titles(ai)
    assert 2 <= len(titles(web)) <= 4 and 2 <= len(titles(ai)) <= 4


def test_nothing_invented(web, ai):
    bank = INPUTS.bank
    lines = {b for e in bank.experience + bank.projects for b in e.bullets}
    lines |= {a.text for a in bank.achievements}
    for r in (web, ai):
        t = r.tailored
        for b in [b for p in t.experience + t.projects for b in p.bullets] + t.achievements:
            assert b.text in lines  # no LLM: every bullet is the bank's own
        assert t.summary in {p.text for p in bank.summaries}
        assert checks.numbers_in(re.sub(r"\\\\[a-z]+", "", r.tex)) <= checks.numbers_in(
            bank.fact_text() + INPUTS.template
        )


def test_gaps_are_listed(web, ai):
    assert "GraphQL" in web.tailored.gaps
    assert "Kubernetes" in ai.tailored.gaps and "2+ years of experience" in ai.tailored.gaps
    assert "Must-haves you don't meet: " in ai.notes[2] and "Kubernetes" in ai.notes[2]
    assert len(ai.notes) == 3


def test_skills_follow_the_job(web, ai):
    web_skills = [s for _g, items in web.tailored.skills for s in items]
    assert (
        web_skills.index("React") < web_skills.index("Node.js") if "Node.js" in web_skills else True
    )
    assert "Tailwind" in web_skills and "RAG" not in web_skills
    ai_skills = [s for _g, items in ai.tailored.skills for s in items]
    assert "RAG" in ai_skills and "Tailwind" not in ai_skills


def test_when_relevant_experience_only_when_asked(web):
    assert [p.entry.id for p in web.tailored.experience] == ["acme"]  # no PHP/MySQL asked


def test_template_head_is_kept_exactly(web):
    head = INPUTS.template[: re.search(r"(?m)^\\section\*", INPUTS.template).start()]
    assert web.tex.startswith(head)
    assert web.tex.rstrip().endswith("\\end{document}")
    assert "\\section*{Projects}" in web.tex and "\\entry{Acme Fictional Pvt.~Ltd.}" not in web.tex


def test_escape():
    assert latex.escape("R&D 50% of $5 #1 a_b") == r"R\&D 50\% of \$5 \#1 a\_b"
    assert latex.escape("**97%** accuracy") == r"\textbf{97\%} accuracy"
    assert latex.escape("2022 -- 2026") == "2022 -- 2026"


def test_writing_rules_fix_and_flag_dashes():
    style = checks.load_writing_rules(ROOT / "profile.example" / "writing-rules.md")
    assert style.no_dashes
    assert style.apply("Built it — fast, 10–20 users") == "Built it, fast, 10 to 20 users"
    assert style.problems("a — b") == ["has an em or en dash"]
    assert style.problems("I am passionate") == ['uses "passionate"']


def test_invented_numbers_and_skills_are_caught():
    src = "Built a RAG search over 1,200 pages with FastAPI"
    assert checks.invented("RAG search over 1200 pages", src) == []
    assert checks.invented("RAG search over 5,000 pages with Kubernetes", src) == [
        "number 5000",
        "skill Kubernetes",
    ]


def _llm(answer: dict) -> LLM:
    def handler(req):
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(answer)}}]})

    return LLM([Provider("https://llm.test", "m")], transport=httpx.MockTransport(handler))


def test_llm_rewording_is_fact_checked():
    answer = {
        "summary": "CS graduate who measures RAG quality: "
        "built a RAG search answering 82% of test questions.",
        "bullets": {
            "0": "Built a RAG search over 1,200 pages that serves 10,000 users with Kubernetes."
        },
    }
    r = tailor(job("jd_ai.txt", "AI Engineer"), INPUTS, llm=_llm(answer), compile_pdf=False)
    first = r.tailored.projects[0].bullets[0] if r.tailored.projects[0].bullets else None
    assert first is not None and "10,000" not in first.text and "Kubernetes" not in first.text
    assert any("number 10000" in x for x in r.refused)
    assert r.tailored.summary == answer["summary"]  # its numbers and skills are in the bank


def bank_of(size: str) -> Bank:
    """Made-up profiles: `sparse` has one project, `long` far more than a page."""
    bank = INPUTS.bank.model_copy(deep=True)
    if size == "sparse":
        bank.experience, bank.achievements = [], []
        bank.projects = bank.projects[:1]
        bank.skills = {"Languages": ["Python", "SQL"]}
    if size == "long":
        line = (
            "Built a payments service in Python and FastAPI that handled {} requests a day, with "
            "retries, idempotency keys and alerts so failed payments were caught early."
        )
        bank.experience = [
            Entry(
                id=f"j{i}",
                org=f"Fictional Company {i}",
                role="Software Engineer",
                dates=f"{2010 + i} -- {2011 + i}",
                include="always",
                tech=["Python", "FastAPI"],
                bullets=[line.format(10 * i + n) for n in range(5)],
            )
            for i in range(9)
        ]
        bank.achievements = [
            Achievement(text=f"**Winner**, fictional contest number {i}.", include="always")
            for i in range(12)
        ]
    return bank


def facts_only(r, bank: Bank) -> bool:
    """Every line on the page is the bank's own."""
    lines = {b for e in bank.experience + bank.projects for b in e.bullets}
    lines |= {a.text for a in bank.achievements}
    t = r.tailored
    shown = [b for p in t.experience + t.projects for b in p.bullets] + t.achievements
    return all(b.text in lines for b in shown) and len({b.text for b in shown}) == len(shown)


def check_size(size: str, title: str, jd: str):
    bank = bank_of(size)
    r = tailor(job(jd, title), Inputs(bank, INPUTS.template, INPUTS.style))
    assert facts_only(r, bank)
    if size == "sparse":
        assert "of the page" in r.short and not r.tailored.cut  # says so, never padded
    if size == "long":
        assert r.tailored.cut and not r.short
        assert r.tailored.experience and r.tailored.projects
    if size == "normal":  # not half empty: other real projects fill the page
        assert len(r.tailored.projects) >= 4
    assert r.tailored.gaps
    return r


SIZES = pytest.mark.parametrize("size", ["sparse", "normal", "long"])


@SIZES
@pytest.mark.skipif(not find_engine(), reason="no LaTeX engine installed")
def test_really_one_page_and_well_used(size):
    for title, jd in (("AI Engineer", "jd_ai.txt"), ("Frontend Developer", "jd_web.txt")):
        r = check_size(size, title, jd)
        assert r.pages == 1 and r.pdf.startswith(b"%PDF"), r.compile_error
        low = {"sparse": 0.2, "normal": 0.7, "long": 0.9}[size]
        assert r.full >= low, (size, title, r.full)


@SIZES
def test_one_page_by_counting_lines_without_latex(size, monkeypatch):
    monkeypatch.setattr("pipeline.tailor.run.find_engine", lambda: None)
    monkeypatch.setattr("pipeline.tailor.compile.find_engine", lambda: None)
    r = check_size(size, "AI Engineer", "jd_ai.txt")
    assert r.pages is None and "no LaTeX engine" in r.compile_error
    lines = fit.estimate_lines(r.tailored, len(bank_of(size).education))
    assert lines <= fit.PAGE_LINES and (size != "long" or lines > 0.85 * fit.PAGE_LINES)


def test_a_tool_the_job_names_never_replaces_the_users_own():
    rules = load_rules()
    same = select.as_job_says
    assert same("PostgreSQL", "Postgres", rules) == "Postgres"
    assert same("React", "React.js", rules) == "React.js"
    assert same("LLMs", "Large Language Models", rules) == "Large Language Models"
    # One rule covers each of these pairs, but they are different tools.
    assert same("Vector databases", "Pinecone", rules) == "Vector databases"
    assert same("Playwright", "Selenium", rules) == "Playwright"
    assert same("HTML", "CSS", rules) == "HTML"
    bank = bank_of("normal")
    jd = Job("AI Engineer", "X", "Requirements\nPython, Pinecone, Containers, GPT-4")
    r = tailor(jd, Inputs(bank, INPUTS.template, INPUTS.style), compile_pdf=False)
    shown = {s for _g, items in r.tailored.skills for s in items}
    assert shown <= set(bank.all_skills()), shown - set(bank.all_skills())


def test_reworded_lines_may_not_claim_more():
    src = "Built a RAG search over 1,200 pages with FastAPI"
    assert checks.unsupported("Built RAG search with FastAPI over 1,200 pages", src) == []
    assert checks.unsupported("Led a team that built a RAG search", src) == [
        "claim: leading people"
    ]
    assert checks.unsupported("Built a RAG search used in production", src) == [
        "claim: production use"
    ]
    assert checks.unsupported("Built a RAG search for Stripe on Zilliz", src) == [
        "name stripe",
        "name zilliz",
    ]


def test_letters(ai):
    d = ai.drafts
    assert "AI Engineer, LLM Applications" in d.cover_letter and "Examplecorp" in d.cover_letter
    assert "[hook:" in d.cover_letter  # nothing known about Examplecorp: a visible gap
    assert len(d.linkedin) <= LINKEDIN_LIMIT
    assert not re.search(r"[—–]", d.cover_letter + d.email + d.linkedin)


def test_hook_from_startups_data_is_dated(tmp_path):
    data = {"startups": [{"name": "Quietco Labs", "rounds": [{"round": "seed", "amount_text": "$2M",
            "announced_at": "2026-12-01T00:00:00Z", "sources": [{"publisher": "Inc42",
            "url": "https://inc42.com/x", "date": "2026-12-01T00:00:00Z"}]}]}]}  # fmt: skip
    (tmp_path / "startups.json").write_text(json.dumps(data))
    hook = find_hook("Quietco Labs Pvt Ltd", tmp_path)
    assert (
        hook.found
        and hook.text == "I saw that Quietco Labs Pvt Ltd raised $2M Seed (Inc42, 1 Dec 2026)."
    )
    assert not find_hook("Nobody Inc", tmp_path).found


def test_full_descriptions_from_hiring_systems():
    ashby = parse_ashby(
        (FIX / "ashby_board.json").read_text(), "04ca13fc-7c2b-4a26-9cb8-f3e0e8ab56bc"
    )
    lever = parse_lever((FIX / "lever_posting.json").read_text())
    gh = parse_greenhouse((FIX / "greenhouse_job.json").read_text())
    assert len(ashby) > 2000 and len(gh) > 2000
    assert "Requirements" in lever and len(lever) > 1000
    assert "<" not in gh[:200]


def test_local_api_answers_only_allowed_origins(tmp_path):
    import threading
    from http.server import ThreadingHTTPServer

    from pipeline.tailor.server import App, allowed_origin, make_handler

    assert allowed_origin("http://localhost:5173", "") and allowed_origin(
        "http://127.0.0.1:4173", ""
    )
    assert allowed_origin("https://me.github.io", "https://me.github.io/")
    assert not allowed_origin("https://evil.example", "https://me.github.io")

    app = App(tmp_path, client=None, llm=None, site="https://me.github.io")  # type: ignore[arg-type]
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(app))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{httpd.server_port}"
    try:
        ok = httpx.get(f"{base}/api/health", headers={"Origin": "http://localhost:5173"})
        assert ok.status_code == 200 and ok.json()["profile"] == "example"
        assert ok.headers["access-control-allow-origin"] == "http://localhost:5173"
        assert (
            httpx.get(f"{base}/api/health", headers={"Origin": "https://evil.example"}).status_code
            == 403
        )
        body = {
            "text": (FIX / "jd_web.txt").read_text(),
            "title": "Frontend Developer",
            "company": "X",
        }
        r = httpx.post(f"{base}/api/tailor", json=body, timeout=120)
        assert r.status_code == 200 and "\\section*{Projects}" in r.json()["tex"]
        assert len(r.json()["notes"]) == 3
        assert httpx.post(f"{base}/api/tailor", json={}).status_code == 400
    finally:
        httpd.shutdown()
