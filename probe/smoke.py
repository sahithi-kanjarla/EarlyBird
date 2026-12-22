"""Throwaway: run the real Freshteam and Zoho Recruit fetchers live."""
from collections import Counter
from datetime import UTC, datetime

from pipeline.config import load_settings
from pipeline.fetchers import FETCHERS
from pipeline.http import PoliteClient
from pipeline.models import Company
from pipeline.region import in_india

BOARDS = [
    ("freshteam", "ninjacart"), ("freshteam", "kwtsteel"), ("freshteam", "amberstudent"),
    ("freshteam", "joinditto"), ("zoho_recruit", "cheq.zohorecruit.in"),
    ("zoho_recruit", "drinkprime.zohorecruit.in"), ("zoho_recruit", "etmoney.zohorecruit.in"),
    ("zoho_recruit", "3coresystems.zohorecruit.com"), ("zoho_recruit", "nosuchco-xyz.zohorecruit.in"),
]
now = datetime.now(UTC)
with PoliteClient(load_settings().user_agent) as c:
    for ats, slug in BOARDS:
        co = Company(id="example.com", name=slug, ats=ats, ats_slug=slug)
        t = datetime.now(UTC)
        r = FETCHERS[ats](c, co, now, set())
        secs = (datetime.now(UTC) - t).total_seconds()
        dated = sum(j.posted_at is not None for j in r.jobs)
        types = Counter(j.type for j in r.jobs)
        print(f"{ats:13} {slug:32} {r.status:9} jobs={len(r.jobs):3} india={sum(in_india(j) for j in r.jobs):3} "
              f"dated={dated:3} types={dict(types)} name={r.company_name!r} {secs:.1f}s {r.error or ''}")
        if r.jobs:
            j = r.jobs[0]
            print(f"   e.g. {j.title!r} | {j.locations} | {j.posted_at} | {j.remote} | {j.apply_url}")
