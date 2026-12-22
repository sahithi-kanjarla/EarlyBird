"""Throwaway: check every Freshteam and Zoho Recruit board Common Crawl knows, as discovery would."""
import shutil
from datetime import UTC, datetime
from pathlib import Path

from pipeline import discover as d
from pipeline.config import load_settings
from pipeline.http import PoliteClient

now = datetime.now(UTC)
tmp = Path("/tmp/probe"); tmp.mkdir(exist_ok=True)
companies = tmp / "companies.yaml"; shutil.copy("data/companies.yaml", companies)
before = companies.read_text()
with PoliteClient(load_settings().user_agent) as c:
    d.CC_PREFIXES[:] = [p for p in d.CC_PREFIXES if p[0] in ("freshteam", "zoho_recruit")]
    leads = d.commoncrawl_leads(c, "CC-MAIN-2026-51")
    print("leads:", len(leads), {a: sum(l.ats == a for l in leads) for a in ("freshteam", "zoho_recruit")})
    store = {}
    d.add_leads(store, leads, now)
    d.save_leads(store, tmp / "leads.json.gz")
    report = d.run_check(c, tmp / "leads.json.gz", companies, now, limit=1000, workers=8,
                         guesses_path=tmp / "guesses.json.gz", progress=print)
print("statuses:", dict(report.statuses))
print("added by system:", dict(report.by_ats), "verified", report.verified, "unverified", report.unverified, "guessed", report.guessed)
for lead in d.load_leads(tmp / "leads.json.gz").values():
    if lead.status == "added":
        print("ADDED", lead.ats, lead.slug, "|", lead.note)
after = companies.read_text()
print("@@YAML-START")
print(after[len(before):] if after.startswith(before) else "(file reordered; diff below)")
print("@@YAML-END")
