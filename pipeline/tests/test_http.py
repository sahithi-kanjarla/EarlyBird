import httpx
import pytest

from pipeline.http import PoliteClient, RobotsBlocked


def make_client(handler, tmp_path=None, **kw):
    return PoliteClient(
        "JobScoop/test",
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
    assert seen["ua"] == "JobScoop/test"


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


def test_retry_after_zero_still_backs_off():
    slept = []

    def handler(req):
        if req.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(429, headers={"retry-after": "0"})

    c = PoliteClient(
        "t", transport=httpx.MockTransport(handler), sleep=slept.append, retries=2, backoff=1.0
    )
    assert c.get("https://x.test/a").status == 429
    assert [s for s in slept if s >= 0.5] == [1.0, 2.0]  # backoff, not Retry-After: 0


def test_workable_429_pauses_the_whole_host():
    slept, calls = [], []

    def handler(req):
        if req.url.path == "/robots.txt":
            return httpx.Response(404)
        calls.append(req.url.path)
        return httpx.Response(429 if len(calls) == 1 else 200, text="{}")

    c = PoliteClient("t", transport=httpx.MockTransport(handler), sleep=slept.append)
    assert c.get("https://apply.workable.com/api/v1/widget/accounts/a").status == 200
    assert len(calls) == 2 and slept and max(slept) > 55  # waited out the 60 s cooldown


def test_workable_is_left_alone_after_ten_refusals():
    asked = []

    def handler(req):
        if req.url.path == "/robots.txt":
            return httpx.Response(404)
        asked.append(req.url.path)
        refuse = "workable" in req.url.host and len(asked) % 3  # every third one gets through
        return httpx.Response(429 if refuse else 200, text="{}")

    c = PoliteClient("t", transport=httpx.MockTransport(handler), sleep=lambda s: None)
    url = "https://apply.workable.com/api/v1/widget/accounts/{}"
    assert [c.get(url.format(n)).status for n in range(9)] == [200] * 4 + [429] * 5
    assert len(asked) == 14  # ten refusals, then no more
    assert c.get("https://x.test/a").status == 200  # other hosts go on


def test_unknown_host_names_are_not_retried():
    calls, slept = [], []

    def handler(req):
        calls.append(req.url.path)
        raise httpx.ConnectError("[Errno -2] Name or service not known")

    c = PoliteClient("t", transport=httpx.MockTransport(handler), sleep=slept.append)
    with pytest.raises(httpx.ConnectError):
        c.get("https://no-such-company.dev/", quick=True)
    assert calls == ["/robots.txt", "/"]  # one try each, no backoff
    assert not [s for s in slept if s >= 0.5]


def test_query_in_url_is_kept_and_merged_with_params():
    seen = []

    def handler(req):
        if req.url.path == "/robots.txt":
            return httpx.Response(404)
        seen.append(str(req.url))
        return httpx.Response(200, text="{}")

    with make_client(handler) as c:
        c.get("https://x.test/s?tags=front_page&n=50")
        c.get("https://x.test/s?tags=a", params={"page": "2"})
    assert seen == ["https://x.test/s?tags=front_page&n=50", "https://x.test/s?tags=a&page=2"]
