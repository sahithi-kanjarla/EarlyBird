"""The "Add a company" workflow (.github/workflows/add-company.yml): check a link, answer.

Everything in the issue is untrusted: anyone can open one. So

- the workflow never puts issue text into a shell command; this module reads it from the
  event file GitHub writes, takes one link out of the form, and validates it;
- `check` runs in a job with no write access. Every request it makes, redirects included,
  must go to a public address, so a link cannot reach the runner's own network;
- `apply` runs in a second job that sees only the small result file, checked again here;
- a company is added at once only when the repository's owner or a collaborator asks. For
  anyone else the answer says what was found, and the owner can comment `/add`.
"""

from __future__ import annotations

import ipaddress
import json
import re
import socket
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from pydantic import ValidationError

from pipeline.companies import load_companies, save_companies
from pipeline.discover import Lead, _ignored, check_lead, registrable, related
from pipeline.http import PoliteClient
from pipeline.links import board_from_url
from pipeline.models import Company

TRUSTED = {"OWNER", "MEMBER", "COLLABORATOR"}
MAX_LINK = 300
LINK, NAME = "company or careers link", "company name"  # the form's labels, in lower case
HOST = re.compile(r"^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$")
SECTION = re.compile(r"^###[ \t]+(.+?)[ \t]*$", re.M)
WHY = {
    "gone": 'its job board answers "not found"',
    "empty": "its job board has no open jobs right now. It will be found again once it has",
    "blocked": "the site's robots.txt asks us not to read its jobs",
    "error": "its job board did not answer properly. Try again later",
    "agency": "most of its posts are for other companies, so it looks like a staffing agency",
    "no_website": "we could not tell which company's website the board belongs to. "
    "Send the company's own website instead",
    "no_proof": "the job board and the website do not belong together",
}


class Refused(ValueError):
    """The link is not one we check; the message is shown to the user."""


@dataclass
class Result:
    status: str  # added | known | not_found | refused | needs_owner
    message: str
    company: dict | None = None
    titles: list[str] = field(default_factory=list)


# ---- reading the issue ------------------------------------------------------------


def form_fields(body: str) -> dict[str, str]:
    """The answers of a GitHub issue form: "### Label" headings with text under them."""
    parts = SECTION.split(body or "")
    return {
        label.strip().lower(): "" if text.strip() == "_No response_" else text.strip()
        for label, text in zip(parts[1::2], parts[2::2], strict=False)
    }


def clean_link(text: str) -> str:
    """One https link to a public website, rebuilt from its checked parts, or Refused."""
    text = text.strip().strip("<>")
    if not text:
        raise Refused("There is no link in the issue.")
    if len(text) > MAX_LINK or re.search(r"[\s\\\x00-\x1f\x7f\"'`$;|<>{}^]", text):
        raise Refused("That is not a plain web address.")
    if "://" not in text:
        text = "https://" + text
    try:
        parts = urlsplit(text)
        host = (parts.hostname or "").encode("idna").decode().lower()
        port = parts.port
    except (UnicodeError, ValueError):
        raise Refused("That is not a web address we can read.") from None
    if parts.scheme not in ("https", "http") or parts.username or parts.password or port:
        raise Refused("Send a normal https:// address, without a port or a login in it.")
    if not HOST.match(host) or host.endswith((".local", ".internal", ".localhost", ".invalid")):
        raise Refused("That is not the address of a public website.")
    path = parts.path if re.fullmatch(r"[\w./%~:@+,()*=&!-]*", parts.path) else ""
    link = f"https://{host}{path}"
    if board_from_url(link):
        return link
    if _ignored(host):
        raise Refused(
            f"{registrable(host)} is a job board, a hiring system we cannot read or a social "
            "site. Send the company's own website or careers page."
        )
    return link


def clean_name(text: str) -> str | None:
    name = " ".join(re.sub(r"[^\w &.,'()+-]", " ", text or "").split())[:60]
    return name if re.search(r"\w", name) else None


# ---- checking (no write access) -----------------------------------------------------


def public_only(request: httpx.Request) -> None:
    """Refuse a request, or a redirect, to anything but a public internet address."""
    host = request.url.host
    if request.url.scheme != "https" and request.url.port not in (None, 80):
        raise httpx.UnsupportedProtocol(f"not allowed: {host}")
    found = {info[4][0] for info in socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)}
    if not found or not all(ipaddress.ip_address(a.split("%")[0]).is_global for a in found):
        raise httpx.UnsupportedProtocol(f"not a public address: {host}")


def guarded(client: PoliteClient) -> PoliteClient:
    client._http.event_hooks = {"request": [public_only]}
    return client


def check(client: PoliteClient, link: str, name: str | None, now: datetime, known) -> Result:
    """`known`: the companies we already check."""
    board = board_from_url(link)
    domain = registrable(urlsplit(link).hostname or "")
    boards = {(c.ats, (c.ats_slug or "").lower()): c for c in known}
    old = boards.get((board[0], board[1].lower())) if board else None
    old = old or next((c for c in known if not board and c.id == domain), None)
    if old:
        return Result("known", f"We already check **{plain(old.name)}** ({old.id}).")
    if board:
        lead = Lead(board[0], board[1], name=name, sources=["user"])
    else:
        lead = Lead("site", domain, name=name, website=link, sources=["user"])
    result = check_lead(client, lead, now, vouched=True)
    company = result.company
    if company is None:
        why = WHY.get(lead.status) or (
            f"we found no job list we can read ({plain(lead.note or 'no careers page')})"
        )
        return Result("not_found", f"Not added: {why}.")
    old = boards.get((company.ats, (company.ats_slug or "").lower()))
    if old or company.id in {c.id for c in known}:
        return Result("known", f"We already check **{plain((old or company).name)}**.")
    row = company.model_dump(mode="json", exclude_defaults=True, exclude_none=True)
    odd = ""
    if not company.ats.startswith("careers") and not related(lead, f"{company.ats_slug}.com"):
        odd = (
            f" Its website links a board named **{plain(company.ats_slug or '')}**, which is not "
            "the company's name, so check that it is theirs."
        )
    return Result(
        "added",
        f"Found **{plain(company.name)}**: {len(result.jobs)} open jobs on "
        f"{'its own careers page' if company.ats.startswith('careers') else company.ats}.{odd}",
        row,
        [plain(j.title) for j in result.jobs[:5]],
    )


def run_check(client: PoliteClient, event: dict, now: datetime, known: list[Company]) -> Result:
    inputs = event.get("inputs")  # a run started by hand from the Actions tab
    if inputs:
        fields = {LINK: str(inputs.get("link") or ""), NAME: str(inputs.get("company") or "")}
    else:
        fields = form_fields(str((event.get("issue") or {}).get("body") or "")[:5000])
    try:
        link = clean_link(fields.get(LINK, ""))
    except Refused as why:
        return Result("refused", f"Not checked: {why}")
    result = check(guarded(client), link, clean_name(fields.get(NAME, "")), now, known)
    if result.status == "added" and not trusted(event):
        result.status = "needs_owner"
    return result


def trusted(event: dict) -> bool:
    """Who asked: the commenter for a `/add` comment, else the author of the issue."""
    if event.get("inputs"):
        return True  # only people with write access can start a run by hand
    actor = event.get("comment") or event.get("issue") or {}
    return actor.get("author_association") in TRUSTED


# ---- answering and adding (write access, only the result file as input) ----------------


def plain(text: str) -> str:
    """Text from outside, safe inside a comment: no markup, links or @mentions."""
    text = re.sub(r"[`*_\[\]<>|#\\]", " ", str(text)).replace("@", "(at)")
    return " ".join(re.sub(r"https?://", "", text).split())[:120]


def load_result(path: Path) -> Result:
    data = json.loads(path.read_text(encoding="utf-8"))
    out = Result(**{k: data.get(k) for k in ("status", "message", "company", "titles")})
    if out.status not in ("added", "known", "not_found", "refused", "needs_owner"):
        raise ValueError(f"unexpected status {out.status!r}")
    return out


def add(result: Result, companies_path: Path) -> bool:
    """Put the checked company on the list. False when it is there already."""
    if result.status != "added" or not result.company:
        return False
    try:
        company = Company(**result.company)
    except ValidationError as exc:
        raise ValueError("the result file does not hold a company") from exc
    listed = load_companies(companies_path)
    if any(
        c.id == company.id or (c.ats, c.ats_slug) == (company.ats, company.ats_slug) for c in listed
    ):
        return False
    save_companies([*listed, company], companies_path)
    return True


def answer(result: Result) -> str:
    lines = [result.message]
    if result.titles:
        lines += ["", *[f"- {t}" for t in result.titles]]
    if result.status == "added":
        lines += [
            "",
            "Added. Its jobs reach the site with the next hourly check. The site "
            "shows jobs in India, or remote and open to India, from the last 30 days.",
        ]
    elif result.status == "needs_owner":
        lines += ["", "It passed the check. The repository owner can add it by commenting `/add`."]
    elif result.status == "not_found":
        lines += ["", "If its jobs are on another page, open a new request with that link."]
    lines += ["", "---", "_Checked by the Add a company workflow._"]
    return "\n".join(lines)
