"""The full job description, fetched from the company's own hiring system when the
saved one is only a snippet. Endpoints checked live on 2026-12-22:

- Ashby:      https://api.ashbyhq.com/posting-api/job-board/{slug} -> jobs[].descriptionPlain
- Lever:      https://api.lever.co/v0/postings/{slug}/{id}
              -> descriptionPlain, lists, additionalPlain
- Greenhouse: https://boards-api.greenhouse.io/v1/boards/{slug}/jobs/{id} -> content (escaped HTML)
"""

from __future__ import annotations

import json

from pipeline.http import PoliteClient
from pipeline.text import html_to_text

ASHBY = "https://api.ashbyhq.com/posting-api/job-board/{slug}"
LEVER = "https://api.lever.co/v0/postings/{slug}/{id}"
GREENHOUSE = "https://boards-api.greenhouse.io/v1/boards/{slug}/jobs/{id}"


def parse_ashby(text: str, job_id: str) -> str:
    job = next((j for j in json.loads(text).get("jobs", []) if j.get("id") == job_id), None)
    return (job or {}).get("descriptionPlain", "").strip()


def parse_lever(text: str) -> str:
    d = json.loads(text)
    parts = [d.get("descriptionPlain", "")]
    for lst in d.get("lists") or []:
        parts.append(f"{lst.get('text', '').strip()}\n{html_to_text(lst.get('content', ''))}")
    parts.append(d.get("additionalPlain", ""))
    return "\n\n".join(p.strip() for p in parts if p and p.strip())


def parse_greenhouse(text: str) -> str:
    return html_to_text(json.loads(text).get("content", ""), escaped=True).strip()


def fetch_full(client: PoliteClient, job_id: str) -> str:
    """Full description for a feed id like "lever:slug:uuid", or "" when the hiring
    system isn't one of these or the request fails (the caller keeps the snippet)."""
    ats, _, rest = job_id.partition(":")
    slug, _, jid = rest.partition(":")
    urls = {"ashby": ASHBY, "lever": LEVER, "greenhouse": GREENHOUSE}
    if ats not in urls or not slug or not jid:
        return ""
    try:
        r = client.get(urls[ats].format(slug=slug, id=jid))
    except Exception:  # noqa: BLE001 - fall back to the snippet
        return ""
    if r.status != 200:
        return ""
    if ats == "ashby":
        return parse_ashby(r.text, jid)
    return parse_lever(r.text) if ats == "lever" else parse_greenhouse(r.text)
