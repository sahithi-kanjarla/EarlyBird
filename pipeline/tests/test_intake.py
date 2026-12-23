"""The "Add a company" workflow: the issue is hostile until proven otherwise."""

import json
import socket
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
import yaml

from pipeline import intake
from pipeline.companies import load_companies, save_companies
from pipeline.http import PoliteClient
from pipeline.models import Company

NOW = datetime(2026, 12, 21, 14, 0, tzinfo=UTC)
ROOT = Path(__file__).parents[2]
JOB = {
    "id": "j1",
    "title": "Backend Engineer @everyone [x](https://evil.test)",
    "jobUrl": "https://jobs.ashbyhq.com/acme/j1",
    "location": "Pune, India",
    "publishedAt": "2026-12-20T10:00:00Z",
    "descriptionPlain": "Acme builds things.",
}


def body(link, name="Acme"):
    return f"### Company or careers link\n\n{link}\n\n### Company name\n\n{name}"


def event(link, who="OWNER", name="Acme"):
    return {"issue": {"body": body(link, name), "author_association": who}}


def client():
    def serve(req: httpx.Request) -> httpx.Response:
        if req.url.host == "acme.com" and req.url.path == "/careers":
            return httpx.Response(200, text='<a href="https://jobs.ashbyhq.com/acme">Jobs</a>')
        if req.url.host == "api.ashbyhq.com":
            return httpx.Response(200, json={"jobs": [JOB]})
        if req.url.host == "sneaky.com":
            return httpx.Response(302, headers={"location": "https://metadata.test/secret"})
        if req.url.host == "metadata.test":
            raise AssertionError("reached a private address")
        return httpx.Response(404)

    return PoliteClient("t", transport=httpx.MockTransport(serve), sleep=lambda s: None)


@pytest.fixture(autouse=True)
def dns(monkeypatch):
    def lookup(host, *_a, **_k):
        ip = "169.254.169.254" if host == "metadata.test" else "93.184.216.34"
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, 0))]

    monkeypatch.setattr(socket, "getaddrinfo", lookup)


def test_a_good_link_from_the_owner_is_added(tmp_path):
    with client() as c:
        result = intake.run_check(c, event("https://acme.com/careers"), NOW, [])
    assert result.status == "added" and result.company["id"] == "acme.com"
    reply = intake.answer(result)
    assert "@" not in reply and "](" not in reply and "https://evil" not in reply
    path = tmp_path / "companies.yaml"
    save_companies([], path)
    assert intake.add(result, path) and not intake.add(result, path)  # adding twice: no change
    (company,) = load_companies(path)
    assert company.ats_slug == "acme" and company.sources == ["user", "discovered"]


def test_a_stranger_gets_an_answer_but_only_the_owner_adds(tmp_path):
    path = tmp_path / "companies.yaml"
    save_companies([], path)
    asked = event("https://acme.com/careers", who="NONE")
    with client() as c:
        result = intake.run_check(c, asked, NOW, [])
        assert result.status == "needs_owner" and not intake.add(result, path)
        assert "`/add`" in intake.answer(result)
        asked["comment"] = {"body": "/add", "author_association": "OWNER"}
        assert intake.run_check(c, asked, NOW, []).status == "added"
        asked["comment"]["author_association"] = "NONE"
        assert intake.run_check(c, asked, NOW, []).status == "needs_owner"


def test_a_run_started_by_hand_uses_its_inputs():
    with client() as c:
        by_hand = {"inputs": {"link": "https://acme.com/careers", "company": "Acme"}}
        assert intake.run_check(c, by_hand, NOW, []).status == "added"
        bad = {"inputs": {"link": "https://127.0.0.1/", "company": ""}}
        assert intake.run_check(c, bad, NOW, []).status == "refused"


def test_a_board_under_another_name_is_added_with_a_warning():
    odd = event("https://zeta.com", name="Zeta Motors")

    def serve(req: httpx.Request) -> httpx.Response:
        if req.url.host == "zeta.com":
            return httpx.Response(200, text='<a href="https://jobs.ashbyhq.com/acme">Jobs</a>')
        if req.url.host == "api.ashbyhq.com":
            return httpx.Response(200, json={"jobs": [JOB]})
        return httpx.Response(404)

    with PoliteClient("t", transport=httpx.MockTransport(serve), sleep=lambda s: None) as c:
        result = intake.run_check(c, odd, NOW, [])
        assert result.status == "added" and result.company["id"] == "zeta.com"
        assert "named **acme**" in result.message and "check that it is theirs" in result.message
        odd["issue"]["author_association"] = "NONE"  # a stranger's word is not enough
        assert intake.run_check(c, odd, NOW, []).status == "needs_owner"


def test_known_companies_and_pages_without_jobs():
    acme = Company(id="acme.com", name="Acme", ats="ashby", ats_slug="acme")
    with client() as c:
        assert intake.run_check(c, event("acme.com"), NOW, [acme]).status == "known"
        by_board = event("https://jobs.ashbyhq.com/acme")
        assert intake.run_check(c, by_board, NOW, [acme]).status == "known"
        none = intake.run_check(c, event("https://nothing.com"), NOW, [])
    assert none.status == "not_found" and "no job list" in none.message


@pytest.mark.parametrize(
    "link",
    [
        "",
        "javascript:alert(1)",
        "file:///etc/passwd",
        "https://localhost/careers",
        "https://127.0.0.1/",
        "https://[::1]/",
        "http://169.254.169.254/latest/meta-data",
        "https://2130706433/",
        "https://acme.com:8080/",
        "https://user:pw@acme.com/",
        "https://acme.com/$(curl evil.test)",
        "https://acme.com/`id`",
        'https://acme.com/"; rm -rf /',
        "https://acme.com/a b",
        "https://build.internal/",
        "https://www.linkedin.com/company/acme",
        "https://www.naukri.com/acme-jobs",
        "https://" + "a" * 400 + ".com",
    ],
)
def test_bad_links_are_refused_without_a_request(link):
    def serve(req):
        raise AssertionError(f"asked {req.url}")

    c = PoliteClient("t", transport=httpx.MockTransport(serve), sleep=lambda s: None)
    result = intake.run_check(c, event(link), NOW, [])
    assert result.status == "refused" and result.company is None


def test_redirects_to_private_addresses_are_not_followed():
    with client() as c:
        result = intake.run_check(c, event("https://sneaky.com/careers"), NOW, [])
    assert result.status == "not_found"


def test_the_result_file_is_checked_again(tmp_path):
    path = tmp_path / "r.json"
    path.write_text(json.dumps({"status": "pwned", "message": ""}))
    with pytest.raises(ValueError):
        intake.load_result(path)
    bad = intake.Result("added", "", {"id": "acme.com", "name": "A", "run": "evil"})
    with pytest.raises(ValueError):
        intake.add(bad, tmp_path / "companies.yaml")


def test_the_workflow_never_uses_issue_text_and_checks_without_write_access():
    text = (ROOT / ".github/workflows/add-company.yml").read_text(encoding="utf-8")
    flow = yaml.safe_load(text)
    assert flow["permissions"] == {} and flow["jobs"]["check"]["permissions"] == {
        "contents": "read"
    }
    for job in flow["jobs"].values():
        for step in job["steps"]:
            assert "${{" not in step.get("run", "")
            for value in step.get("env", {}).values():
                assert not any(x in value for x in ("issue.body", "issue.title", "inputs."))
