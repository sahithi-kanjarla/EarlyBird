"""When a LinkedIn or X post was written, read from the number in its address.

Both sites number posts by time. LinkedIn: the first bits of an activity, share or ugcPost
id are Unix milliseconds (id >> 22). X: the same shift, counted from X's own start time.
This needs no request to either site, and is better than a search engine's crawl date.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime

LINKEDIN_ID = re.compile(r"(?:activity|share|ugcpost)[-:](\d{17,20})", re.I)
X_ID = re.compile(r"(?:x|twitter)\.com/[^/]+/status/(\d{15,20})", re.I)
X_EPOCH_MS = 1288834974657


def date_in_url(url: str) -> datetime | None:
    if m := LINKEDIN_ID.search(url):
        ms = int(m.group(1)) >> 22
    elif m := X_ID.search(url):
        ms = (int(m.group(1)) >> 22) + X_EPOCH_MS
    else:
        return None
    when = datetime.fromtimestamp(ms / 1000, tz=UTC)
    return when if 2010 <= when.year <= 2100 else None
