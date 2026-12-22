"""Throwaway: is Freshteam's datePosted a real publish date?"""
from collections import Counter
from datetime import UTC, datetime, timedelta

import yaml

from pipeline.config import load_settings
from pipeline.fetchers import FETCHERS, freshteam, jsonld
from pipeline.http import PoliteClient
from pipeline.models import Company

now = datetime.now(UTC)
rows = [r for r in yaml.safe_load(open("data/companies.yaml")) if r.get("ats") == "freshteam"]
with PoliteClient(load_settings().user_agent) as c:
    for r in rows:
        co = Company(**r)
        res = FETCHERS["freshteam"](c, co, now, set())
        dates = sorted(j.posted_at for j in res.jobs if j.posted_at)
        fresh = sum(now - d < timedelta(hours=24) for d in dates)
        print(f"{co.ats_slug:24} {res.status:6} jobs={len(res.jobs):3} fresh24={fresh:3} "
              f"oldest={dates[0] if dates else None} newest={dates[-1] if dates else None} {res.error or ''}")
        if fresh:
            print("   fresh times:", Counter(d.strftime('%Y-%m-%d %H:%M') for d in dates if now - d < timedelta(hours=24)).most_common(4))
    # mesh: which page fails, and how
    page = c.get("https://mesh.freshteam.com/jobs")
    for job_id, path in freshteam.job_links(page.text).items():
        r = c.get("https://mesh.freshteam.com" + path)
        print("mesh", job_id, path, r.status, len(r.text), len(jsonld.postings_in(r.text)), r.text[:200].replace("\n", " "))
