import httpx
import pytest

from pipeline.http import PoliteClient, RobotsBlocked


def make_client(handler, tmp_path=None, **kw):
    return PoliteClient(
        "Earlybird/test",
        cache_dir=tmp_path,
        transport=httpx.MockTransport(handler),
        sleep=lambda s: None,
        **kw,
    )


def test_sends_user_agent_and_returns_body():
    seen = {}

    def handler(req):
        if req.url.path == "/robots.txt":
            return httpx.Response(404)
        seen["ua"] = req.headers["user-agent"]
        return httpx.Response(200, text='{"ok": 1}')

    with make_client(handler) as c:
        assert c.get("https://x.test/a").json() == {"ok": 1}
    assert seen["ua"] == "Earlybird/test"


def test_retries_on_429_then_succeeds():
    calls = []

    def handler(req):
        if req.url.path == "/robots.txt":
            return httpx.Response(404)
        calls.append(1)
        return (
            httpx.Response(429, headers={"retry-after": "1"})
            if len(calls) < 3
            else (httpx.Response(200, text="ok"))
        )

    with make_client(handler) as c:
        assert c.get("https://x.test/a").text == "ok"
    assert len(calls) == 3


def test_gives_up_after_retries():
    def handler(req):
        return httpx.Response(404) if req.url.path == "/robots.txt" else httpx.Response(503)

    with make_client(handler, retries=2) as c:
        assert c.get("https://x.test/a").status == 503


def test_etag_cache_serves_304(tmp_path):
    def handler(req):
        if req.url.path == "/robots.txt":
            return httpx.Response(404)
        if req.headers.get("if-none-match") == 'W/"1"':
            return httpx.Response(304)
        return httpx.Response(200, text="body", headers={"etag": 'W/"1"'})

    with make_client(handler, tmp_path) as c:
        first = c.get("https://x.test/a")
        second = c.get("https://x.test/a")
    assert not first.from_cache
    assert second.from_cache and second.text == "body" and second.status == 200


def test_robots_disallow_is_respected():
    def handler(req):
        if req.url.path == "/robots.txt":
            return httpx.Response(200, text="User-agent: *\nDisallow: /api/\n")
        return httpx.Response(200, text="ok")

    with make_client(handler) as c:
        assert c.get("https://x.test/jobs").text == "ok"
        with pytest.raises(RobotsBlocked):
            c.get("https://x.test/api/thing")


def test_robots_401_means_allowed():
    def handler(req):
        return httpx.Response(401) if req.url.path == "/robots.txt" else httpx.Response(200)

    with make_client(handler) as c:
        assert c.allowed("https://api.x.test/posting-api/job-board/a")
