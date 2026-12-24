"""Tailor everything for one job: resume (.tex + PDF, one page), a 3-line note, cover
letter, cold email and LinkedIn note. Used by the CLI and the local API."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path

from pipeline.config import DATA_DIR, ROOT
from pipeline.http import PoliteClient
from pipeline.llm import LLM
from pipeline.tailor.bank import Bank, load_bank
from pipeline.tailor.checks import WritingRules, load_writing_rules
from pipeline.tailor.compile import Compiled, compile_tex, find_engine
from pipeline.tailor.fit import ENOUGH, by_counting, fit_page
from pipeline.tailor.fulljd import fetch_full
from pipeline.tailor.jd import read_jd
from pipeline.tailor.latex import render
from pipeline.tailor.letters import Drafts, draft, find_hook, polish
from pipeline.tailor.select import Tailored, tailor_content
from pipeline.tailor.write import reword
from pipeline.text import html_to_text


@dataclass
class Job:
    title: str
    company: str
    text: str
    url: str = ""
    id: str = ""


@dataclass
class Inputs:
    bank: Bank
    template: str
    style: WritingRules


@dataclass
class Result:
    job: Job
    tex: str
    tailored: Tailored
    drafts: Drafts
    notes: list[str]
    pdf: bytes | None = None
    pages: int | None = None
    engine: str | None = None
    compile_error: str = ""
    refused: list[str] = field(default_factory=list)
    full: float | None = None  # how much of the page is used, 0 to 1
    short: str = ""  # says so when the profile has too little for a full page


def load_inputs(profile_dir: Path) -> Inputs:
    """profile/ if it has a project bank, else the committed example."""
    if not (profile_dir / "projects.yaml").exists():
        profile_dir = ROOT / "profile.example"
    return Inputs(
        bank=load_bank(profile_dir / "projects.yaml"),
        template=(profile_dir / "resume-template.tex").read_text(encoding="utf-8"),
        style=load_writing_rules(profile_dir / "writing-rules.md"),
    )


def job_from_feed(
    job_id: str, data_dir: Path = DATA_DIR, client: PoliteClient | None = None
) -> Job:
    """A feed job. The saved description is a snippet, so with a client the full one is
    fetched from the company's hiring system (falls back to the snippet)."""
    feed = json.loads((data_dir / "jobs.json").read_text(encoding="utf-8"))
    job = next((j for j in feed["jobs"] if j["id"] == job_id), None)
    if not job:
        raise LookupError(f"no job {job_id!r} in jobs.json")
    shard = data_dir / "details" / f"{job['shard']:02d}.json"
    detail = json.loads(shard.read_text(encoding="utf-8")).get(job_id, {}) if shard.exists() else {}
    company = feed["companies"].get(job["company_id"], {}).get("name", job["company_id"])
    text = detail.get("description") or ""
    full = fetch_full(client, job_id) if client else ""
    text = full if len(full) > len(text) else text
    if not text:
        raise LookupError(f"job {job_id!r} has no description saved")
    return Job(job["title"], company, text, job.get("apply_url", ""), job_id)


def job_from_page(html: str, url: str, title: str = "", company: str = "") -> Job:
    text = html_to_text(html)
    if not title:
        m = re.search(r"<title[^>]*>(.*?)</title>", html, re.I | re.S)
        title = html_to_text(m.group(1)).split("|")[0].strip() if m else ""
    return Job(title, company, text, url)


def covered(t: Tailored, tex: str, bank: Bank) -> tuple[list[str], list[str], list[str]]:
    """The JD's top terms: on the page, held but left off, and not in the profile at all."""
    plain = re.sub(r"\\[a-zA-Z]+|[{}]", " ", tex)
    have = "\n".join(
        [bank.fact_text(), *(f for e in bank.projects + bank.experience for f in e.fits)]
    )
    shown, left_off, lacking = [], [], []
    for k in sorted(t.jd.skills, key=lambda k: -t.jd.skills[k])[:10]:
        label, pat = t.jd.spelling.get(k, k), t.jd.patterns[k]
        if pat.search(plain):
            shown.append(label)
        elif pat.search(have):
            left_off.append(label)
        elif label not in t.gaps:
            lacking.append(label)
    return shown, left_off, lacking


def note_lines(t: Tailored, tex: str, bank: Bank) -> list[str]:
    picked = "; ".join(
        f"{p.entry.title} ({', '.join(p.matched[:3]) or 'closest fit'})" for p in t.projects
    )
    shown, left_off, lacking = covered(t, tex, bank)
    keywords = ", ".join(shown) or "none of its named skills"
    if left_off:
        keywords += f"; you have but left off for space: {', '.join(left_off)}"
    gaps = ", ".join(t.gaps) if t.gaps else "none found in the description"
    if lacking:
        gaps += f"; also named, not in your profile: {', '.join(lacking)}"
    return [
        f"Projects: {picked or 'none'}.",
        f"Keywords covered: {keywords}.",
        f"Must-haves you don't meet: {gaps}.",
    ]


def tailor(job: Job, inputs: Inputs, llm: LLM | None = None, data_dir: Path = DATA_DIR,
           compile_pdf: bool = True) -> Result:  # fmt: skip
    bank = inputs.bank
    terms = bank.all_skills() + [f for e in bank.projects + bank.experience for f in e.fits]
    jd = read_jd(job.text, job.title, job.company, extra_terms=terms)
    t = tailor_content(inputs.bank, jd)
    refused = reword(t, inputs.bank, llm, inputs.style)
    compiled: Compiled | None = None

    def measure(now: Tailored) -> tuple[int, float]:
        nonlocal compiled
        compiled = compile_tex(render(inputs.template, now, bank.education))
        if not compiled.pages:
            return 1, 1.0  # LaTeX failed: more lines would not help
        return compiled.pages, 1.0 if compiled.full is None else compiled.full

    pages, full, short = None, None, ""
    if compile_pdf:
        engine = find_engine()
        pages, full = fit_page(t, bank, measure if engine else by_counting(len(bank.education)))
        compiled = compile_tex(render(inputs.template, t, bank.education))
        if pages == 1 and full < ENOUGH:
            short = too_little(full)
    tex = render(inputs.template, t, bank.education)
    drafts = draft(t, inputs.bank, find_hook(job.company, data_dir), inputs.style)
    refused += polish(drafts, t, inputs.bank, llm, inputs.style)
    return Result(
        job=job,
        tex=tex,
        tailored=t,
        drafts=drafts,
        notes=note_lines(t, tex, bank),
        pdf=compiled.pdf if compiled else None,
        pages=compiled.pages if compiled else None,
        engine=compiled.engine if compiled else None,
        compile_error=compiled.error if compiled else "",
        refused=refused,
        full=full if compiled and compiled.pages else None,
        short=short,
    )


def too_little(full: float) -> str:
    return (
        f"Your profile fills about {round(full * 20) * 5}% of the page. Add more real projects, "
        "jobs or bullets to projects.yaml. We never pad it."
    )


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:60] or "job"


def write_outputs(r: Result, out_dir: Path) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    files = {
        "resume.tex": r.tex,
        "notes.md": "\n".join(f"- {n}" for n in [*r.notes, *filter(None, [r.short])]) + "\n",
        "cover-letter.md": r.drafts.cover_letter + "\n",
        "email.md": f"Subject: {r.drafts.email_subject}\n\n{r.drafts.email}\n",
        "linkedin.txt": r.drafts.linkedin + "\n",
    }
    written = []
    for name, text in files.items():
        (out_dir / name).write_text(text, encoding="utf-8")
        written.append(out_dir / name)
    if r.pdf:
        (out_dir / "resume.pdf").write_bytes(r.pdf)
        written.append(out_dir / "resume.pdf")
    return written
