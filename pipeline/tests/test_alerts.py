"""Alerts: which jobs count as strong and fresh, the message, and the Telegram calls."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

import httpx

from pipeline import alerts
from pipeline.match import Match

NOW = datetime(2026, 12, 22, 10, 0, tzinfo=UTC)


def job(id_: str, seen_h: float, posted_h: float | None = 1, **kw) -> dict:
    ago = lambda h: (NOW - timedelta(hours=h)).isoformat()  # noqa: E731
    return {"id": id_, "company_id": "acme", "title": f"Engineer {id_}", "apply_url": f"https://acme.test/{id_}",
            "locations": ["Hyderabad, India"], "remote": False, "first_seen_at": ago(seen_h),
            "posted_at": ago(posted_h) if posted_h is not None else None,
            "baseline": False, **kw}  # fmt: skip


def test_fresh_rules():
    assert alerts.is_fresh(job("a", 0.5), NOW)
    assert not alerts.is_fresh(job("b", 3), NOW)  # seen 3h ago: an earlier run had it
    assert not alerts.is_fresh(job("c", 0.5, posted_h=30), NOW)  # old posting, just found
    assert alerts.is_fresh(job("d", 0.5, posted_h=None), NOW)
    assert not alerts.is_fresh(job("e", 0.5, is_repost=True), NOW)
    assert alerts.is_fresh(job("f", 0.5, posted_h=1, baseline=True), NOW)  # first run: ATS date
    assert not alerts.is_fresh(job("g", 0.5, posted_h=5, baseline=True), NOW)


def test_pick_strong_fresh_unsent(monkeypatch):
    feed = {
        "companies": {"acme": {"name": "Acme"}},
        "jobs": [job("a", 0.5), job("b", 0.5), job("c", 0.5), job("d", 5)],
    }
    scores = {"a": Match(True, 82, reasons=["AI Engineer role"]), "b": Match(True, 60),
              "c": Match(False, 90, why_not="dealbreaker"), "d": Match(True, 95)}  # fmt: skip
    monkeypatch.setattr(alerts, "rank", lambda f, p, now: [(j, scores[j["id"]]) for j in f["jobs"]])
    got = alerts.pick(feed, None, NOW, sent={}, min_score=70)  # type: ignore[arg-type]
    assert [a.job["id"] for a in got] == ["a"] and got[0].company == "Acme"
    assert alerts.pick(feed, None, NOW, sent={"a": "x"}, min_score=70) == []  # type: ignore[arg-type]


def test_quiet_hours_india():
    assert alerts.quiet(datetime(2026, 12, 22, 18, 0, tzinfo=UTC))  # 23:30 IST
    assert alerts.quiet(datetime(2026, 12, 22, 1, 0, tzinfo=UTC))  # 06:30 IST
    assert not alerts.quiet(datetime(2026, 12, 22, 2, 0, tzinfo=UTC))  # 07:30 IST


def test_message_is_escaped_and_capped():
    j = {"title": "R&D <AI> Engineer"}
    m = Match(True, 80, reasons=["Python"])
    many = [alerts.Alert(job(str(i), 0.5, **j), "Acme & Co", m) for i in range(7)]
    text = alerts.message(many, "https://me.github.io/jobscoop/")
    assert text.startswith("<b>7 new strong matches</b>")
    assert "R&amp;D &lt;AI&gt; Engineer" in text and "Acme &amp; Co" in text
    assert text.count("80% match") == alerts.MAX_PER_MESSAGE and "…and 2 more." in text
    assert 'href="https://me.github.io/jobscoop/"' in text


def test_send_and_setup_against_telegram_shape():
    seen = {}

    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path.endswith("/sendMessage"):
            seen.update(json.loads(req.content))
            return httpx.Response(200, json={"ok": True, "result": {"message_id": 1}})
        if req.url.path.endswith("/getUpdates"):
            msg = {
                "update_id": 1,
                "message": {"chat": {"id": 4242, "first_name": "Asha", "type": "private"}},
            }
            return httpx.Response(200, json={"ok": True, "result": [msg]})
        return httpx.Response(
            401, json={"ok": False, "error_code": 401, "description": "Unauthorized"}
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as c:
        alerts.send(c, "t", "4242", "<b>hi</b>", silent=True)
        assert seen["disable_notification"] is True and seen["parse_mode"] == "HTML"
        assert seen["chat_id"] == "4242" and seen["link_preview_options"] == {"is_disabled": True}
        assert alerts.chats(c, "t") == [("4242", "Asha")]
    bad = httpx.Client(
        transport=httpx.MockTransport(
            lambda r: httpx.Response(401, json={"ok": False, "description": "Unauthorized"})
        )
    )
    try:
        alerts.send(bad, "t", "1", "x", silent=False)
        raise AssertionError("should raise")
    except RuntimeError as e:
        assert "Unauthorized" in str(e)


def test_sent_list_forgets_after_30_days(tmp_path):
    path = tmp_path / "alerts.json"
    alerts.save_sent(path, {"old": (NOW - timedelta(days=40)).isoformat(), "new": NOW.isoformat()})
    assert alerts.load_sent(path, NOW) == {"new": NOW.isoformat()}
    assert alerts.load_sent(tmp_path / "missing.json", NOW) == {}


def test_a_refused_message_is_tried_again_for_a_day(tmp_path, monkeypatch):
    f = {"companies": {}, "jobs": [job("a", 0.5)]}
    monkeypatch.setattr(alerts, "rank", lambda f, p, now: [(j, Match(True, 90)) for j in f["jobs"]])
    found = alerts.pick(f, None, NOW, {}, 50)
    sent: dict[str, str] = {}
    alerts.mark(sent, found, NOW, ok=False)
    path = tmp_path / "alerts.json"
    alerts.save_sent(path, sent)
    later = NOW + timedelta(hours=5)  # no longer "new" by itself
    ids = [a.job["id"] for a in found]
    again = alerts.pick(f, None, later, alerts.load_sent(path, later), 50)
    assert [a.job["id"] for a in again] == ids
    alerts.mark(sent, again, later, ok=True)
    assert alerts.pick(f, None, later, sent, 50) == [] and set(sent) == set(ids)
    assert alerts.load_sent(path, NOW + timedelta(days=2)) == {}


def test_only_remote_jobs_say_remote():
    assert alerts.place({"locations": ["Pune"], "remote": "unknown"}) == "Pune"
    assert alerts.place({"locations": ["India"], "remote": "remote"}) == "India (remote)"
