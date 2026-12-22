"""Open lists of dated opportunities (live-checked 2026-12-22, docs/opportunities.md):

- ML Contests: AI and data competitions, the JSON behind mlcontests.com.
- Codeforces: programming contests, its official API.
- confs.tech: developer conferences and calls for talks, open data.
- ccf-deadlines: paper deadlines of computer science conferences, open data.
- FOSS United: free and open source events across India, its public timeline page.

Each reader takes the fetched text and returns upcoming items; nothing is guessed.
"""

from __future__ import annotations

import html
import json
import re
from datetime import UTC, datetime, timedelta, timezone

import yaml

from pipeline.opportunities.model import Opportunity

RAW = "https://raw.githubusercontent.com"
ML_CONTESTS = f"{RAW}/mlcontests/mlcontests.github.io/master/competitions.json"
CODEFORCES = "https://codeforces.com/api/contest.list?gym=false"
CONFS = RAW + "/tech-conferences/conference-data/main/conferences/{year}/{topic}.json"
CONF_TOPICS = ["general", "javascript", "python", "data", "devops", "security", "api", "opensource"]
PAPERS = RAW + "/ccfddl/ccf-deadlines/main/conference/{file}.yml"
PAPER_FILES = {  # file -> field
    "AI/iclr": "AI",
    "AI/nips": "AI",
    "AI/icml": "AI",
    "AI/aaai": "AI",
    "AI/ijcai": "AI",
    "AI/colm": "Language models",
    "AI/acl": "Language and NLP",
    "AI/emnlp": "Language and NLP",
    "AI/naacl": "Language and NLP",
    "AI/cvpr": "Computer vision",
    "MX/www": "Web",
    "DB/cikm": "Data and search",
    "DB/sigir": "Data and search",
    "SE/icse": "Software engineering",
    "SE/fse": "Software engineering",
    "SE/ase": "Software engineering",
}
FOSS_UNITED = "https://fossunited.org/events/timeline"
IST = timezone(timedelta(hours=5, minutes=30))


def _end_of(day: datetime) -> datetime:
    """A date with no time means the whole day."""
    return day.replace(hour=23, minute=59, tzinfo=UTC)


def _day(text: str | None, fmt: str = "%Y-%m-%d") -> datetime | None:
    try:
        return datetime.strptime(text or "", fmt).replace(tzinfo=UTC)
    except ValueError:
        return None


# ---------- competitions ----------


def ml_contests(text: str, now: datetime) -> list[Opportunity]:
    out = []
    for r in json.loads(text)["data"]:
        day = _day(r.get("deadline"), "%d %b %Y")
        if not day or _end_of(day) < now:
            continue
        # Teams must often register earlier than they submit: that date is the one to meet.
        entry = _day(r.get("registration-deadline"), "%d %b %Y") or day
        platform = r.get("platform") or ""
        by = r.get("sponsor") or ""
        url = re.sub(r"[?&]ref=mlcontests", "", r["url"])
        out.append(
            Opportunity(
                id=f"ml:{url}",
                name=r["name"],
                org=" on ".join(
                    x for x in (by, "" if platform == "Independent" else platform) if x
                ),
                url=url,
                kind="hackathon" if "hackathon" in r.get("tags", []) else "competition",
                what="AI and data competition: " + ", ".join(r.get("tags", [])[:4]) + ".",
                tags=["ai", "online"],
                status="open" if _end_of(entry) >= now else "closed",
                deadline=_end_of(min(entry, day)),
                deadline_label="Enter by" if entry < day else "Closes",
                location="Online",
                pay=f"Prizes: {r['prize']}" if r.get("prize") else "",
                source="ML Contests",
                checked_at=now,
            )
        )
    return [o for o in out if o.status == "open"]


def codeforces(text: str, now: datetime, days: int = 21) -> list[Opportunity]:
    out = []
    for c in json.loads(text)["result"]:
        start = datetime.fromtimestamp(c.get("startTimeSeconds", 0), tz=UTC)
        if c.get("phase") != "BEFORE" or start > now + timedelta(days=days):
            continue
        hours = c["durationSeconds"] / 3600
        out.append(
            Opportunity(
                id=f"cf:{c['id']}",
                name=c["name"],
                org="Codeforces",
                url="https://codeforces.com/contests",
                kind="competition",
                what=f"Online programming contest, {hours:g} hours.",
                tags=["coding", "online"],
                status="upcoming",
                starts_at=start,
                ends_at=start + timedelta(seconds=c["durationSeconds"]),
                location="Online",
                who="Anyone with a Codeforces account",
                cost="Free",
                grad_ok=True,
                india_ok=True,
                source="Codeforces API",
                checked_at=now,
            )
        )
    return sorted(out, key=lambda o: o.starts_at or now)


# ---------- conferences: attend, or give a talk ----------


def conferences(text: str, topic: str, now: datetime, days: int = 120) -> list[Opportunity]:
    """In India or online; and calls for talks that also take online speakers or are in India."""
    out = []
    for c in json.loads(text):
        start = _day(c.get("startDate"))
        india = c.get("country") == "India"
        online = bool(c.get("online"))
        if not start or not (india or online) or _end_of(start) < now:
            continue
        end = _day(c.get("endDate")) or start
        place = ", ".join(x for x in (c.get("city"), c.get("country")) if x)
        place = " and online".join([place, ""]) if place and online else place or "Online"
        common = {
            "org": "",
            "tags": [topic, *(["online"] if online else []), *(["india"] if india else [])],
            "starts_at": start,
            "ends_at": _end_of(end),
            "location": place,
            "india_ok": True,
            "source": "confs.tech",
            "checked_at": now,
        }
        if start <= now + timedelta(days=days):
            out.append(
                Opportunity(
                    id=f"conf:{c['url']}",
                    name=c["name"],
                    url=c["url"],
                    kind="event",
                    what="Developer conference.",
                    status="upcoming" if start > now else "open",
                    **common,
                )
            )
        closes = _day(c.get("cfpEndDate"))
        if c.get("cfpUrl") and closes and _end_of(closes) >= now:
            out.append(
                Opportunity(
                    id=f"cfp:{c['url']}",
                    name=f"Give a talk at {c['name']}",
                    url=c["cfpUrl"],
                    kind="talk",
                    what="Call for talks. A good way to be seen, also for first-time speakers.",
                    status="open",
                    deadline=_end_of(closes),
                    deadline_label="Send your idea by",
                    **common,
                )
            )
    return out


# ---------- research papers ----------


def _offset(zone: str) -> timezone:
    m = re.fullmatch(r"UTC([+-]\d{1,2})", zone or "")
    return timezone(timedelta(hours=int(m.group(1)) if m else -12))  # AoE is UTC-12


def papers(text: str, field: str, now: datetime, days: int = 120) -> list[Opportunity]:
    out = []
    for conf in yaml.safe_load(text) or []:
        for c in conf.get("confs") or []:
            for t in c.get("timeline") or []:
                raw = str(t.get("abstract_deadline") or t.get("deadline") or "")
                try:
                    due = datetime.strptime(raw, "%Y-%m-%d %H:%M:%S")
                except ValueError:
                    continue  # "TBD"
                due = due.replace(tzinfo=_offset(c.get("timezone", "")))
                if not now <= due <= now + timedelta(days=days):
                    continue
                abstract = bool(t.get("abstract_deadline"))
                out.append(
                    Opportunity(
                        id=f"paper:{c['id']}:{raw[:10]}",
                        name=f"{conf['title']} {c['year']}: call for papers",
                        org=conf.get("description", ""),
                        url=c.get("link", ""),
                        kind="paper",
                        what=f"{field} research conference, {c.get('date', 'date not stated')}. "
                        "Its workshops usually take shorter papers and open later.",
                        tags=["research", field.lower()],
                        status="open",
                        deadline=due.astimezone(UTC),
                        deadline_label="Abstract due" if abstract else "Paper due",
                        location=c.get("place", ""),
                        who="Anyone with original research; no degree is asked for",
                        grad_ok=True,
                        india_ok=True,
                        source="ccf-deadlines",
                        checked_at=now,
                    )
                )
    return out


# ---------- FOSS United events ----------

_EVENT = re.compile(r'class="timeline-event-wrapper"(.*?)>\s*<a\s+href="([^"]*)"', re.S)
_DATA = re.compile(r'data-([\w-]+)="([^"]*)"')


def foss_united(text: str, now: datetime, days: int = 90) -> list[Opportunity]:
    out = []
    for attrs, href in _EVENT.findall(text):
        a = {k: html.unescape(v).strip() for k, v in _DATA.findall(attrs)}
        try:
            start = datetime.fromisoformat(a["start"]).replace(tzinfo=IST)
            end = datetime.fromisoformat(a["end"]).replace(tzinfo=IST)
        except (KeyError, ValueError):
            continue
        if end < now or start > now + timedelta(days=days):
            continue
        url = f"https://fossunited.org{href}" if href.startswith("/") else href
        city = a.get("city", "")
        online = city.lower() == "online"
        out.append(
            Opportunity(
                id=f"foss:{a.get('event-id') or url}",
                name=a.get("name", ""),
                org="FOSS United",
                url=html.unescape(url),
                kind="event",
                what="Free and open source community event.",
                tags=["open_source", "online" if online else "in_person", "india"],
                status="upcoming" if start > now else "open",
                starts_at=start.astimezone(UTC),
                ends_at=end.astimezone(UTC),
                location="Online" if online else f"{city}, India" if city else "India",
                india_ok=True,
                source="FOSS United",
                checked_at=now,
            )
        )
    return out
