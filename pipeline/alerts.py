"""`python -m pipeline alerts`: a Telegram message for strong, fresh matches (PRD Phase 8).

Runs right after `jobs` in the hourly workflow. A job is alerted once, when it is:
new in this run (first seen within the last `FRESH_HOURS`, and not part of a first-run
baseline), posted within 24 hours (or no posted date), still in its company's feed (it
is in this run's jobs.json), past the profile's hard filters and scoring at least
`min_score`. Alerted ids are kept in data/state/alerts.json (on the `data` branch).

Telegram Bot API (checked 2026-12-22): POST /bot<token>/sendMessage with chat_id, text,
parse_mode, disable_notification, link_preview_options; GET /bot<token>/getUpdates for
the chat id after the user messages the bot. A wrong token answers 401.
"""

from __future__ import annotations

import html
import json
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx

from pipeline.match import Match, rank
from pipeline.profile import Profile

API = "https://api.telegram.org/bot{token}/{method}"
FRESH_HOURS = 2  # hourly runs, with room for a late or skipped one
POSTED_HOURS = 24
MAX_PER_MESSAGE = 5
KEEP_DAYS = 30
RETRY = "retry:"  # marks an alert Telegram refused; tried again for RETRY_HOURS
RETRY_HOURS = 24
IST = timezone(timedelta(hours=5, minutes=30))
QUIET = (23, 7)  # silent from 23:00 to 07:00 India time


@dataclass
class Alert:
    job: dict[str, Any]
    company: str
    match: Match


def _dt(text: str | None) -> datetime | None:
    if not text:
        return None
    d = datetime.fromisoformat(text.replace("Z", "+00:00"))
    return d if d.tzinfo else d.replace(tzinfo=UTC)


def is_fresh(job: dict[str, Any], now: datetime) -> bool:
    """New since the last run or two. On a first run (`baseline`) every job looks new, so
    only the hiring system's own posted date counts then (PRD 6.1)."""
    if job.get("is_repost"):
        return False
    seen, posted = _dt(job.get("first_seen_at")), _dt(job.get("posted_at"))
    if job.get("baseline"):
        return posted is not None and timedelta(0) <= now - posted <= timedelta(hours=FRESH_HOURS)
    if not seen or now - seen > timedelta(hours=FRESH_HOURS):
        return False
    return posted is None or now - posted <= timedelta(hours=POSTED_HOURS)


def pick(feed: dict[str, Any], p: Profile, now: datetime, sent: dict[str, str],
         min_score: int) -> list[Alert]:  # fmt: skip
    names = feed.get("companies", {})
    out = []
    for job, m in rank(feed, p, now):
        new = is_fresh(job, now) or RETRY + job["id"] in sent
        if m.ok and m.score >= min_score and job["id"] not in sent and new:
            out.append(
                Alert(job, names.get(job["company_id"], {}).get("name", job["company_id"]), m)
            )
    return out


def quiet(now: datetime) -> bool:
    hour = now.astimezone(IST).hour
    start, end = QUIET
    return hour >= start or hour < end


def place(job: dict[str, Any]) -> str:
    where = ", ".join(job.get("locations") or [])[:60]
    return (
        f"{where} (remote)"
        if job.get("remote") == "remote" and where
        else ("Remote" if job.get("remote") == "remote" else where)
    )


def message(alerts: list[Alert], site: str = "") -> str:
    """Telegram HTML: one block per job, then a link to the rest on the site."""
    head = f"<b>{len(alerts)} new strong match{'es' if len(alerts) > 1 else ''}</b>"
    blocks = []
    for a in alerts[:MAX_PER_MESSAGE]:
        e = html.escape
        reasons = " · ".join(a.match.reasons[:3])
        lines = [
            f'<b><a href="{e(a.job["apply_url"], quote=True)}">{e(a.job["title"])}</a></b>',
            f"{e(a.company)} · {e(place(a.job)) or 'place not stated'} · {a.match.score}% match",
        ]
        if reasons:
            lines.append(e(reasons))
        blocks.append("\n".join(lines))
    more = len(alerts) - MAX_PER_MESSAGE
    tail = []
    if more > 0:
        tail.append(f"…and {more} more.")
    if site:
        tail.append(f'<a href="{html.escape(site, quote=True)}">Open JobScoop</a>')
    return "\n\n".join([head, *blocks, *([" ".join(tail)] if tail else [])])


def send(client: httpx.Client, token: str, chat_id: str, text: str, silent: bool) -> None:
    r = client.post(
        API.format(token=token, method="sendMessage"),
        json={
            "chat_id": chat_id,
            "text": text,
            "parse_mode": "HTML",
            "disable_notification": silent,
            "link_preview_options": {"is_disabled": True},
        },
    )
    data = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    if r.status_code != 200 or not data.get("ok"):
        raise RuntimeError(
            f"Telegram said HTTP {r.status_code}: {data.get('description', r.text[:120])}"
        )


def chats(client: httpx.Client, token: str) -> list[tuple[str, str]]:
    """(chat id, name) of everyone who has messaged the bot recently."""
    r = client.get(API.format(token=token, method="getUpdates"))
    data = r.json()
    if not data.get("ok"):
        raise RuntimeError(f"Telegram said: {data.get('description', r.status_code)}")
    seen: dict[str, str] = {}
    for u in data.get("result", []):
        chat = (u.get("message") or u.get("edited_message") or {}).get("chat") or {}
        if "id" in chat:
            seen[str(chat["id"])] = (
                chat.get("first_name") or chat.get("title") or chat.get("username") or ""
            )
    return list(seen.items())


def load_sent(path: Path, now: datetime) -> dict[str, str]:
    if not path.exists():
        return {}
    sent = json.loads(path.read_text(encoding="utf-8"))

    def recent(key: str, stamp: str) -> bool:
        keep = timedelta(hours=RETRY_HOURS) if key.startswith(RETRY) else timedelta(days=KEEP_DAYS)
        return (_dt(stamp) or now) >= now - keep

    return {k: v for k, v in sent.items() if recent(k, v)}


def mark(sent: dict[str, str], found: list[Alert], now: datetime, ok: bool) -> None:
    """Record a send. A failed one is kept for the next runs, from its first failure."""
    stamp = now.isoformat(timespec="seconds")
    for a in found:
        if ok:
            sent.pop(RETRY + a.job["id"], None)
            sent[a.job["id"]] = stamp
        else:
            sent.setdefault(RETRY + a.job["id"], stamp)


def save_sent(path: Path, sent: dict[str, str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(sent, indent=0, sort_keys=True), encoding="utf-8")
