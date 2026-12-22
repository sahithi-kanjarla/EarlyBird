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
from pipeline.tailor import checks, latex
from pipeline.tailor.compile import find_engine
from pipeline.tailor.fulljd import parse_ashby, parse_greenhouse, parse_lever
from pipeline.tailor.letters import LINKEDIN_LIMIT, find_hook
from pipeline.tailor.run import Job, load_inputs, tailor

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


def test_cuts_lines_until_one_page(monkeypatch):
    from pipeline.tailor import run as trun
    from pipeline.tailor.compile import Compiled

    calls = []

    def fake_compile(tex):
        calls.append(tex.count("\\item"))
        return Compiled("fake", b"%PDF", 2 if len(calls) < 3 else 1)

    monkeypatch.setattr(trun, "compile_tex", fake_compile)
    r = tailor(job("jd_ai.txt", "AI Engineer"), INPUTS)
    assert r.pages == 1 and len(r.tailored.cut) == 2
    assert calls[0] > calls[-1]


@pytest.mark.skipif(not find_engine(), reason="no LaTeX engine installed")
def test_really_compiles_to_one_page(web, ai):
    for r in (
        tailor(job("jd_web.txt", "Frontend Developer"), INPUTS),
        tailor(job("jd_ai.txt", "AI Engineer"), INPUTS),
    ):
        assert r.pages == 1, r.compile_error
        assert r.pdf and r.pdf.startswith(b"%PDF")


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
