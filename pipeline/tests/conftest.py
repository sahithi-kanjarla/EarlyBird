"""Offline ATS server built from the recorded fixtures."""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from pathlib import Path

import httpx
import pytest

from pipeline.http import PoliteClient

FIX = Path(__file__).parent / "fixtures"
# Recorded careers pages (JSON-LD fallback): host -> {path: fixture file}.
CAREERS_PAGES: dict[str, dict[str, str]] = {
    "railway.com": {
        "/careers": "railway.careers.html",
        "/careers/infra-platform": "railway.infra-platform.html",
        "/careers/full-stack": "railway.full-stack.html",
        "/careers/developer-relations": "railway.developer-relations.html",
    },
    "lobox.com": {"/jobs/job-details/agent": "lobox.agent.html"},
}


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def _not_found(ats: str) -> httpx.Response:
    case = json.loads(_read(FIX / ats / "_not_found.json"))
    return httpx.Response(case["status"], text=case["body"])


class FakeAts:
    """Serves fixture files for Greenhouse, Lever and Ashby URLs.

    `edit[(ats, slug)]` can change the job list before it is served, e.g. to drop a job.
    """

    def __init__(self) -> None:
        self.edit: dict[tuple[str, str], Callable[[object], object]] = {}
        self.calls: list[str] = []

    def _serve(self, ats: str, slug: str, path: Path, list_key: str | None) -> httpx.Response:
        if not path.exists():
            return _not_found(ats)
        data = json.loads(_read(path))
        fn = self.edit.get((ats, slug))
        if fn:
            if list_key:
                data[list_key] = fn(data[list_key])
            else:
                data = fn(data)
        return httpx.Response(200, json=data)

    def __call__(self, req: httpx.Request) -> httpx.Response:
        self.calls.append(str(req.url))
        host, path = req.url.host, req.url.path
        if path == "/robots.txt":
            return httpx.Response(404)
        if host == "boards-api.greenhouse.io":
            m = re.fullmatch(r"/v1/boards/([^/]+)(/jobs(?:/(\d+))?)?", path)
            if not m:
                return httpx.Response(404)
            slug, jobs, job_id = m.groups()
            if not jobs:
                p = FIX / "greenhouse" / f"{slug}.board.json"
                return (
                    httpx.Response(200, text=_read(p)) if p.exists() else _not_found("greenhouse")
                )
            if job_id:
                content = FIX / "greenhouse" / f"{slug}.content.json"
                if content.exists():
                    for j in json.loads(_read(content))["jobs"]:
                        if str(j["id"]) == job_id:
                            return httpx.Response(200, json=j)
                return _not_found("greenhouse")
            name = f"{slug}.content.json" if req.url.params.get("content") else f"{slug}.json"
            return self._serve("greenhouse", slug, FIX / "greenhouse" / name, "jobs")
        if host in ("api.lever.co", "api.eu.lever.co"):
            slug = path.rsplit("/", 1)[1]
            if slug == "spotify":
                return httpx.Response(200, json=[])
            if host == "api.eu.lever.co":
                return _not_found("lever")
            return self._serve("lever", slug, FIX / "lever" / f"{slug}.json", None)
        if host.endswith(".keka.com") and path == "/careers/api/jobs/default/active":
            slug = host.split(".")[0]
            p = FIX / "keka" / f"{slug}.json"
            if not p.exists():
                case = json.loads(_read(FIX / "keka" / "_not_found.json"))
                return httpx.Response(case["status"], text=case["body"])
            return self._serve("keka", slug, p, None)
        if host == "apply.workable.com":
            m = re.fullmatch(r"/api/v1/widget/accounts/([^/]+)", path)
            slug = m.group(1) if m else ""
            return self._serve("workable", slug, FIX / "workable" / f"{slug}.json", "jobs")
        if host.endswith(".recruitee.com") and path == "/api/offers/":
            slug = host.split(".")[0]
            return self._serve("recruitee", slug, FIX / "recruitee" / f"{slug}.json", "offers")
        if host.endswith(".freshteam.com"):
            slug = host.split(".")[0]
            m = re.fullmatch(r"/jobs(?:/([\w-]+)/[^/]+)?", path)
            name = f"{slug}.{m.group(1)}.html" if m and m.group(1) else f"{slug}.html"
            page = FIX / "freshteam" / name
            keep = self.edit.get(("freshteam", slug), lambda _: True)
            if m and m.group(1) and not keep(path):
                return httpx.Response(404, text="Not Found")
            if not m or not page.exists():
                return httpx.Response(200, text=_read(FIX / "freshteam" / "_not_found.html"))
            return httpx.Response(200, text=_read(page))
        if re.search(r"\.zohorecruit\.(com|in|eu)$", host) and path == "/jobs/Careers":
            page = FIX / "zoho_recruit" / f"{host}.html"
            fallback = FIX / "zoho_recruit" / "_not_found.html"
            return httpx.Response(200, text=_read(page if page.exists() else fallback))
        if host == "api.gem.com":
            page = FIX / "gem" / f"{path.split('/')[3]}.json"
            if not page.exists():
                return httpx.Response(404, json={"code": 404, "message": "not found"})
            return httpx.Response(200, text=_read(page))
        if host == "www.amazon.jobs" and path == "/en/search.json":
            return httpx.Response(200, text=_read(FIX / "amazon" / "india.json"))
        if path.startswith("/api/pcsx/"):
            slug = host.split(".")[0]
            kind = "search" if path.endswith("/search") else "details"
            page = FIX / "eightfold" / f"{slug}.{kind}.json"
            if not page.exists():
                return httpx.Response(404, text="Not Found")
            return httpx.Response(200, text=_read(page))
        if host == "careers.kula.ai":
            page = FIX / "kula" / f"{path.strip('/')}.html"
            if not page.exists():
                return httpx.Response(404, text="Not Found")
            return httpx.Response(200, text=_read(page))
        if host.endswith(".oraclecloud.com") and "/recruitingCEJobRequisition" in path:
            kind = "details" if path.endswith("Details") else "search"
            page = FIX / "oracle" / f"{host.split('.')[0]}.{kind}.json"
            if not page.exists():
                return httpx.Response(404, text="Not Found")
            return httpx.Response(200, text=_read(page))
        if host.endswith(".teamtailor.com") and path == "/jobs.rss":
            page = FIX / "teamtailor" / f"{host.split('.')[0]}.rss"
            if not page.exists():
                return httpx.Response(404, text="Not Found")
            return httpx.Response(200, text=_read(page))
        if path == "/widgets" and req.method == "POST":
            kind = "details" if json.loads(req.content)["ddoKey"] == "jobDetail" else "search"
            self.calls[-1] += f"#{kind}"
            page = FIX / "phenom" / f"{host}.{kind}.json"
            if not page.exists():
                return httpx.Response(404, text="Not Found")
            return httpx.Response(200, text=_read(page))
        if host in CAREERS_PAGES:
            page = CAREERS_PAGES[host].get(path.rstrip("/") or "/")
            if page is None:
                return httpx.Response(404, text="Not Found")
            return httpx.Response(200, text=_read(FIX / "careers_page" / page))
        if host == "api.ashbyhq.com":
            slug = path.rsplit("/", 1)[1]
            return self._serve("ashby", slug, FIX / "ashby" / f"{slug}.json", "jobs")
        return httpx.Response(404)


@pytest.fixture
def fake_ats() -> FakeAts:
    return FakeAts()


@pytest.fixture
def client(fake_ats) -> PoliteClient:
    c = PoliteClient("JobScoop/test", transport=httpx.MockTransport(fake_ats), sleep=lambda s: None)
    yield c
    c.close()
