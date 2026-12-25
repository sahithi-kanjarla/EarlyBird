"""The jobs run: fetch every board, update history, verify, write `data/jobs.json`."""

from __future__ import annotations

import json
import re
import threading
import time
import zlib
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from itertools import combinations
from pathlib import Path

from pipeline import region as region_mod
from pipeline import state as state_mod
from pipeline.company_facts import load_startups
from pipeline.company_type import is_agency, named_agency
from pipeline.enrich import company_row, hints, job_facts
from pipeline.fetchers import FETCHERS, BoardResult
from pipeline.fetchers.base import INDIA_RECENT
from pipeline.freshness import age_label, is_fresh, merge_duplicates, shown_time
from pipeline.http import PoliteClient
from pipeline.links import board_url
from pipeline.models import Company, Job
from pipeline.text import norm_title
from pipeline.verify import verify

FEED_DAYS = INDIA_RECENT.days  # jobs.json keeps open jobs new within this many days
PROGRESS_EVERY = 1000  # boards between two progress lines in the log
ACTIVE_DAYS = 7  # boards with a new job this recently are checked every run
QUIET_EVERY = timedelta(hours=12)  # other boards are checked this often
RUN_EVERY = timedelta(hours=1)  # the scheduled jobs run (.github/workflows/pages.yml)
SLOTS = int(QUIET_EVERY / RUN_EVERY)  # quiet boards are spread over this many runs
GRACE = timedelta(minutes=10)
HOT_DAYS = 14  # a quick run checks boards with a job for the region this recent
QUICK_GAP = timedelta(minutes=10)  # but not one that was just checked
HIRING_FILE = "hiring_companies.json"
DETAIL_SHARDS = 64  # descriptions live in data/details/NN.json, loaded when a job is opened
DETAIL_FIELDS = ("description", "verify_reasons")


@dataclass
class RunReport:
    boards: Counter[str] = field(default_factory=Counter)
    merge: state_mod.MergeReport | None = None
    open_jobs: int = 0
    feed_jobs: int = 0
    fresh_24h: int = 0
    fresh_48h: int = 0
    skipped_dead: int = 0
    skipped_quiet: int = 0
    seconds: float = 0.0
    errors: list[str] = field(default_factory=list)
    # Where the time went: "fetch", "merge", "feed", and "fetch:<ats>" (summed over workers).
    timings: Counter[str] = field(default_factory=Counter)


def fetch_all(
    client: PoliteClient,
    companies: list[Company],
    st: state_mod.State,
    now: datetime,
    workers: int,
    timings: Counter[str] | None = None,
) -> list[tuple[Company, BoardResult]]:
    index = state_mod.open_index(st)
    for job_id in unread(st, now):  # as if new, so its full posting is fetched once
        index[job_id.rsplit(":", 1)[0]].discard(job_id)
    timings = Counter() if timings is None else timings
    lock = threading.Lock()
    left = Counter(c.ats for c in companies)
    began = time.monotonic()

    def one(company: Company) -> tuple[Company, BoardResult]:
        key = state_mod.board_key(company.ats, company.ats_slug or "")
        start = time.monotonic()
        res = FETCHERS[company.ats](client, company, now, index.get(key, set()))
        with lock:
            timings[f"fetch:{company.ats}"] += time.monotonic() - start
            left[company.ats] -= 1
            if left.total() and left.total() % PROGRESS_EVERY == 0:
                rest = ", ".join(f"{ats} {n}" for ats, n in left.most_common() if n)
                print(f"  {time.monotonic() - began:.0f}s: still to read: {rest}", flush=True)
        return company, res

    with ThreadPoolExecutor(max_workers=workers) as pool:
        return list(pool.map(one, companies))


def unread(st: state_mod.State, now: datetime) -> list[str]:
    """Recent open jobs for India whose skills and years were never read from the full
    posting (first seen before we did that, or its page failed to load that time). Each is
    asked for once more; `settle` then marks the ones that still have no text."""
    since = now - timedelta(days=FEED_DAYS)
    return [
        j.id
        for j in st.open_jobs()
        if j.skills is None
        and (shown_time(j) or j.first_seen_at) >= since
        and region_mod.open_to_india(j)
    ]


def settle(st: state_mod.State, asked: list[str], now: datetime) -> None:
    """Postings asked for again whose board answered but gave no text: they have none."""
    for job_id in asked:
        job = st.jobs.get(job_id)
        board = st.boards.get(job_id.rsplit(":", 1)[0])
        if job and job.skills is None and board and board.last_ok_at == now:
            job.skills = []


def unmarked(st: state_mod.State, now: datetime) -> set[str]:
    """Boards with a job posted in the last ACTIVE_DAYS but no `last_new_at` (saved before
    posting dates counted). Each is checked once, which sets it."""
    since = now - timedelta(days=ACTIVE_DAYS)
    return {
        key
        for j in st.open_jobs()
        if j.posted_at and j.posted_at > since
        for key in [j.id.rsplit(":", 1)[0]]
        if key in st.boards and st.boards[key].last_new_at is None
    }


def resting(board: state_mod.BoardState | None, now: datetime) -> bool:
    """A board that keeps failing is asked once a day, not every run (and never given up on)."""
    return bool(
        board
        and board.misses >= state_mod.FAILING
        and board.last_try_at
        and now - board.last_try_at < state_mod.ASK_AGAIN
    )


def slot(key: str) -> int:
    """A quiet board's fixed run slot: one hour of each 12-hour block of the day (UTC)."""
    return zlib.crc32(key.encode()) % SLOTS


def due(board: state_mod.BoardState | None, now: datetime, key: str = "") -> bool:
    """Check a board this run? New, failing and recently active boards: always.
    Quiet boards: every QUIET_EVERY (their new jobs still carry the ATS's posted date), in
    their own slot, so a twelfth of them is checked each hourly run instead of all of them
    at once. A board that missed its slot (late or skipped runs) is checked at
    the next run."""
    unsure = board and board.last_status == state_mod.UNSURE
    if board is None or board.last_ok_at is None or board.misses or unsure:
        return True
    if board.last_new_at and now - board.last_new_at < timedelta(days=ACTIVE_DAYS):
        return True
    age = now - board.last_ok_at
    if age >= QUIET_EVERY + RUN_EVERY - GRACE:
        return True
    in_slot = (now.hour // int(RUN_EVERY.total_seconds() // 3600)) % SLOTS == slot(key)
    return in_slot and age >= RUN_EVERY - GRACE


def hot_boards(st: state_mod.State, now: datetime, region: str = "india") -> set[str]:
    """Boards that posted a job for this region in the last HOT_DAYS: a few hundred of the
    thousands, and where the next one is likeliest. A quick run checks only these."""
    since = now - timedelta(days=HOT_DAYS)
    return {
        j.id.rsplit(":", 1)[0]
        for j in st.open_jobs()
        if (shown_time(j) or since) > since and region_mod.keep(j, region)
    }


def agencies(open_jobs: list[Job], companies: list[Company]) -> set[str]:
    """Which of these companies are staffing agencies: by name, or by the posts we have text for."""
    ids = {c.id for c in companies}
    texts: dict[str, list[str]] = {}
    for j in open_jobs:
        if j.company_id in ids and j.description:
            texts.setdefault(j.company_id, []).append(j.description)
    by_posts = {cid for cid, found in texts.items() if is_agency(found)}
    return by_posts | {c.id for c in companies if named_agency(c)}


# "AI Co-Founder / CPTO (100% remote)": a call to start a company, not a job at one. One
# programme posts the same call for hundreds of cities. "Chief of Staff to Co-Founder" is a job.
FOUNDER_CALL = re.compile(r"\bco-?\s?found(er)?\b", re.I)
WORKS_FOR_FOUNDER = re.compile(
    r"\b(to|for|with|of) (the |our )?(ceo (and|&) )?co-?\s?founder|office|assistant|associate", re.I
)


def is_founder_call(title: str) -> bool:
    return bool(FOUNDER_CALL.search(title)) and not WORKS_FOR_FOUNDER.search(title)


def feed(
    st: state_mod.State, companies: dict[str, Company], now: datetime, region: str = "all"
) -> list[Job]:
    """Open jobs new within FEED_DAYS, verified, duplicates merged, newest first.
    `region` "india": only jobs in India or remote and open to India (pipeline/region.py)."""
    since = now - timedelta(days=FEED_DAYS)
    recent = []
    for job in st.open_jobs():
        when = shown_time(job) or job.first_seen_at
        if job.is_repost or when < since or job.company_id not in companies:
            continue
        if not region_mod.keep(job, region) or is_founder_call(job.title):
            continue
        recent.append(verify(job, companies[job.company_id]))
    out = agencies(st.open_jobs(), [companies[i] for i in {j.company_id for j in recent}])
    recent = [j for j in recent if j.company_id not in out]
    recent = without_twins(recent, companies)
    merged = merge_duplicates(recent)
    merged.sort(key=lambda j: shown_time(j) or j.first_seen_at, reverse=True)
    return merged


def without_twins(jobs: list[Job], companies: dict[str, Company]) -> list[Job]:
    """One employer listed twice ("coupang.com", "coupang.jobs") shows each job once. Two companies
    are twins when at least two jobs, and half of what the smaller one has, share title, places
    and either the text or the company's name: two startups that both want a "Software Engineer"
    in Bengaluru are not twins. The copy stays with the company whose website links its board,
    then the bigger one."""

    def key(j: Job) -> tuple[str, tuple[str, ...]]:
        return norm_title(j.title), tuple(sorted(j.locations))

    def same_name(a: str, b: str) -> bool:
        one, two = (re.sub(r"[^a-z0-9]", "", companies[i].name.lower()) for i in (a, b))
        return min(len(one), len(two)) >= 4 and (one.startswith(two) or two.startswith(one))

    size = Counter(j.company_id for j in jobs)
    groups: dict[tuple, dict[str, str]] = {}  # title and places -> company -> start of the text
    for j in jobs:
        text = " ".join((j.description or "").lower().split())[:300]
        groups.setdefault(key(j), {}).setdefault(j.company_id, text)
    shared: Counter[tuple[str, str]] = Counter()
    for texts in groups.values():
        if len(texts) <= 4:  # more: a common title in a big city, not one employer
            for a, b in combinations(sorted(texts), 2):
                shared[(a, b)] += bool(texts[a] and texts[a] == texts[b]) or same_name(a, b)
    better: dict[str, set[str]] = {}
    for (a, b), n in shared.items():
        if n >= 2 and 2 * n >= min(size[a], size[b]):
            first, second = sorted((a, b), key=lambda i: (not companies[i].ats_linked, -size[i], i))
            better.setdefault(second, set()).add(first)
    return [j for j in jobs if not better.get(j.company_id, set()) & groups[key(j)].keys()]


def shard_of(job_id: str) -> int:
    return zlib.crc32(job_id.encode()) % DETAIL_SHARDS


def write_feed(
    path: Path,
    jobs: list[Job],
    companies: dict[str, Company],
    now: datetime,
    open_roles: dict[str, int] | None = None,
    open_jobs: list[Job] | None = None,
) -> None:
    """Write the list (`jobs.json`, small) and the details (`details/NN.json`).
    Each list entry has `shard`: the details file holding its description, plus the
    skills, domains and years asked that matching needs (pipeline/enrich.py).
    `open_roles`: open jobs per company id across all its boards (default: count `jobs`).
    `open_jobs`: every open job we hold, for where each company hires. What the startups files
    beside `path` say about a company is added to it."""
    used = {j.company_id for j in jobs}
    rows, shards = [], {}
    for j in jobs:
        row = j.model_dump(mode="json", exclude_none=True)
        detail = {k: row.pop(k) for k in DETAIL_FIELDS if k in row}
        row.update(job_facts(j).as_row())
        row.update(hints(j))
        row["shard"] = shard_of(j.id)
        shards.setdefault(row["shard"], {})[j.id] = detail
        rows.append(row)
    startups = load_startups(path.parent)
    theirs: dict[str, list[Job]] = {}
    for j in jobs if open_jobs is None else open_jobs:
        if j.company_id in used:
            theirs.setdefault(j.company_id, []).append(j)
    data = {
        "generated_at": now.isoformat(timespec="seconds"),
        "window_days": FEED_DAYS,
        "count": len(jobs),
        "companies": {
            cid: company_row(
                companies[cid],
                [j for j in jobs if j.company_id == cid],
                (open_roles or Counter(j.company_id for j in jobs)).get(cid, 0),
                startups.get(cid),
                theirs.get(cid),
            )
            for cid in sorted(used)
        },
        "jobs": rows,
    }
    details = path.parent / "details"
    details.mkdir(parents=True, exist_ok=True)
    for n in range(DETAIL_SHARDS):
        _write_json(details / f"{n:02d}.json", shards.get(n, {}))
    _write_json(path, data)


def _write(
    path: Path, jobs: list[Job], companies: dict[str, Company], now: datetime, st: state_mod.State
) -> None:
    open_jobs = st.open_jobs()
    write_feed(path, jobs, companies, now, Counter(j.company_id for j in open_jobs), open_jobs)


def write_index(path: Path, companies: list[Company]) -> None:
    """`companies_index.json`: every company we check, as [domain, name, ats, slug].
    The web app loads it only to look up a company named in a pasted hiring post."""
    rows = sorted({(c.id, c.name, c.ats, c.ats_slug or "") for c in companies})
    _write_json(path, [list(r) for r in rows])


def write_hiring(
    path: Path, companies: list[Company], open_jobs: list[Job], now: datetime, region: str = "all"
) -> int:
    """`hiring_companies.json`: every listed company with an open job for this region (of any
    age), newest first, with the day we added it. The Startups page shows the new ones."""
    roles = Counter(
        j.company_id
        for j in open_jobs
        if region_mod.keep(j, region) and not is_founder_call(j.title)
    )
    for cid in agencies(open_jobs, [c for c in companies if c.id in roles]):
        del roles[cid]
    rows = [
        {
            "id": c.id,
            "name": c.name,
            "website": str(c.website) if c.website else None,
            "board": board_url(c),
            "verified": c.ats_linked,
            "roles": roles[c.id],
            "added": c.first_seen_at.isoformat(timespec="seconds") if c.first_seen_at else None,
        }
        for c in companies
        if roles[c.id]
    ]
    rows.sort(key=lambda r: (r["added"] or "", r["roles"]), reverse=True)
    _write_json(path, {"generated_at": now.isoformat(timespec="seconds"), "companies": rows})
    return len(rows)


def _write_json(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)


def run(
    client: PoliteClient,
    companies: list[Company],
    state_path: Path,
    feed_path: Path,
    now: datetime,
    workers: int = 8,
    include_dead: bool = False,
    check_all: bool = False,
    always: set[str] | None = None,
    region: str = "all",
    quick: bool = False,
) -> tuple[RunReport, list[Job]]:
    """`always`: board keys checked every run regardless of schedule (the watchlist).
    `quick`: check only those, the hot boards and ones never checked before
    (about a minute, between full runs).
    `region`: which jobs the feed keeps ("india" or "all"); the state keeps every job."""
    started = time.monotonic()
    report = RunReport()
    st = state_mod.load(state_path)
    active = []
    # Boards whose India jobs were never read in full, and boards with recent postings that the
    # history does not call active yet: both are due now, whatever their slot.
    asked = unread(st, now)
    owed = {i.rsplit(":", 1)[0] for i in asked} | unmarked(st, now)
    owed |= always or set()
    hot = hot_boards(st, now, region) | (always or set()) if quick else set()
    for c in companies:
        board = st.boards.get(state_mod.board_key(c.ats, c.ats_slug or ""))
        key = state_mod.board_key(c.ats, c.ats_slug or "")
        if resting(board, now) and not include_dead:
            report.skipped_dead += 1
        elif quick:
            just = board and board.last_ok_at and now - board.last_ok_at < QUICK_GAP
            unsure = board and board.last_status == state_mod.UNSURE
            if (key in hot or not board or unsure) and not just:
                active.append(c)
            else:
                report.skipped_quiet += 1
        elif check_all or key in owed or due(board, now, key):
            active.append(c)
        else:
            report.skipped_quiet += 1
    lap = time.monotonic()
    results = fetch_all(client, active, st, now, workers, report.timings)
    report.timings["fetch"] = time.monotonic() - lap
    for _company, res in results:
        report.boards[res.status] += 1
        if res.error:
            report.errors.append(f"{res.ats}:{res.slug} {res.error}")
    lap = time.monotonic()
    report.merge = state_mod.merge(st, results, now)
    settle(st, asked, now)
    report.timings["merge"] = time.monotonic() - lap
    lap = time.monotonic()
    by_id = {c.id: c for c in companies}
    jobs = feed(st, by_id, now, region)
    _write(feed_path, jobs, by_id, now, st)
    write_index(feed_path.parent / "companies_index.json", companies)
    write_hiring(feed_path.parent / HIRING_FILE, companies, st.open_jobs(), now, region)
    state_mod.save(st, state_path)
    report.timings["feed"] = time.monotonic() - lap
    report.open_jobs = len(st.open_jobs())
    report.feed_jobs = len(jobs)
    report.fresh_24h = sum(is_fresh(j, 24, now) for j in jobs)
    report.fresh_48h = sum(is_fresh(j, 48, now) for j in jobs)
    report.seconds = time.monotonic() - started
    return report, jobs


FETCH_EVERY = timedelta(minutes=50)  # a scheduled run fetches when the data is older than this


QUICK_EVERY = timedelta(minutes=20)  # after this long, a run in between does a quick fetch


def save_last_fetch(path: Path, now: datetime, quick: bool = False) -> None:
    """Remember when every due board was last checked (`fetched_at`), and when any fetch, quick
    or full, last ran (`quick_at`). A small file next to the state."""
    full = now if not quick else last_fetch(path)
    data = {"quick_at": now.isoformat(timespec="seconds")}
    if full:
        data["fetched_at"] = full.isoformat(timespec="seconds")
    _write_json(path, data)


def last_fetch(path: Path, key: str = "fetched_at") -> datetime | None:
    if not path.exists():
        return None
    when = json.loads(path.read_text(encoding="utf-8")).get(key)
    return datetime.fromisoformat(when) if when else None


def fetch_mode(path: Path, now: datetime) -> str:
    """What a run nobody asked anything special of should do: "true" (full fetch), "quick", or
    "false" (only rebuild). Several workflows can end within minutes of each other, and each
    starts one, so without this the same boards were asked two or three times in a row."""
    if fetch_due(path, now):
        return "true"
    last = max(filter(None, (last_fetch(path), last_fetch(path, "quick_at"))))
    return "quick" if now - last >= QUICK_EVERY else "false"


# How old each file on the site may get before a reader should be told. GitHub starts only
# some of the scheduled runs, so these are well above the intervals asked for (docs/deploy.md).
MAX_AGE_HOURS = {
    "jobs": 8,
    "posts": 12,
    "news": 14,
    "opportunities": 36,
    "startups": 48,
}


def data_status(folder: Path, last: Path, now: datetime) -> dict[str, dict]:
    """When each kind of data was last really checked, and how old it may get: `{"jobs": {"at":
    ..., "max_age_hours": 8}, ...}`. The site can compare `at` with the reader's clock."""
    out = {}
    for name, hours in MAX_AGE_HOURS.items():
        if name == "jobs":
            when = last_fetch(last)
            at = when.isoformat(timespec="seconds") if when else None
        else:
            file = folder / f"{name}.json"
            at = _generated_at(file) if file.exists() else None
        if at:
            out[name] = {"at": at, "max_age_hours": hours}
    return out


def _generated_at(file: Path) -> str | None:
    try:
        return json.loads(file.read_text(encoding="utf-8")).get("generated_at")
    except (ValueError, AttributeError):
        return None


def stale(status: dict[str, dict], now: datetime) -> list[str]:
    """One line for each kind of data older than it may get."""
    out = []
    for name, row in status.items():
        hours = (now - datetime.fromisoformat(row["at"])).total_seconds() / 3600
        if hours > row["max_age_hours"]:
            out.append(f"{name}: last checked {hours:.0f} hours ago")
    return out


def add_status(feed_path: Path, last: Path, now: datetime) -> list[str]:
    """Write `data_status` into jobs.json (its readers ignore fields they do not know)."""
    status = data_status(feed_path.parent, last, now)
    if feed_path.exists():
        data = json.loads(feed_path.read_text(encoding="utf-8"))
        jobs = data.pop("jobs")  # keep the long list last
        _write_json(feed_path, {**data, "data_status": status, "jobs": jobs})
    return stale(status, now)


def fetch_due(path: Path, now: datetime) -> bool:
    """Has it been long enough since the last fetch? GitHub drops many scheduled runs, so the
    workflow asks several times an hour and this keeps the fetches about an hour apart."""
    last = last_fetch(path)
    return last is None or now - last >= FETCH_EVERY


def rebuild(
    companies: list[Company], state_path: Path, feed_path: Path, region: str = "all"
) -> tuple[datetime, int] | None:
    """Write the feed again from the saved history, without fetching anything. The feed is
    dated at the last check in the history, so the site never claims to be newer than it is.
    None when there is no history yet."""
    st = state_mod.load(state_path)
    checked = [b.last_ok_at for b in st.boards.values() if b.last_ok_at]
    if not checked:
        return None
    now = max(checked)
    by_id = {c.id: c for c in companies}
    found = feed(st, by_id, now, region)
    _write(feed_path, found, by_id, now, st)
    write_index(feed_path.parent / "companies_index.json", companies)
    write_hiring(feed_path.parent / HIRING_FILE, companies, st.open_jobs(), now, region)
    return now, len(found)


def fresh_lines(jobs: list[Job], companies: dict[str, Company], hours: float, now: datetime):
    """Human-readable lines for `jobs --fresh N`."""
    for j in jobs:
        if not is_fresh(j, hours, now):
            continue
        name = companies[j.company_id].name if j.company_id in companies else j.company_id
        where = ", ".join(j.locations[:2]) + (" +more" if len(j.locations) > 2 else "")
        badge = "verified" if j.verified else "unverified"
        yield (
            f"{age_label(j, now):>9} | {j.title[:60]:60} | {name[:20]:20} | "
            f"{where[:30]:30} | {j.type:10} | {j.remote:7} | {badge}\n"
            f"{'':>9}   {j.apply_url}"
        )
