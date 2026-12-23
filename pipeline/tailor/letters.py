"""Cover letter, cold email and LinkedIn note, from the same facts as the resume.

The one company hook is looked up in data we already hold (a funding round in
startups.json, or a headline in news.json), always with its source and date. With
nothing found it stays a visible [bracket] for the user to fill in."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from pipeline.llm import LLM
from pipeline.startups.merge import name_key
from pipeline.tailor.bank import Bank
from pipeline.tailor.checks import WritingRules, invented
from pipeline.tailor.select import Tailored

LINKEDIN_LIMIT = 300


@dataclass
class Hook:
    text: str  # one sentence, ready to use
    source: str = ""  # "Inc42, 21 Dec 2026"
    url: str = ""

    @property
    def found(self) -> bool:
        return bool(self.source)


def _day(iso: str) -> str:
    try:
        day = datetime.fromisoformat(iso.replace("Z", "+00:00"))
        return f"{day.day} {day:%b %Y}"  # "%-d" does not exist on Windows
    except ValueError:
        return iso[:10]


def find_hook(company: str, data_dir: Path) -> Hook:
    key = name_key(company)
    path = data_dir / "startups.json"
    if key and path.exists():
        for s in json.loads(path.read_text(encoding="utf-8")).get("startups", []):
            if name_key(s.get("name", "")) != key or not s.get("rounds"):
                continue
            r = s["rounds"][0]
            src = (r.get("sources") or [{}])[0]
            what = (
                " ".join(x for x in (r.get("amount_text"), _stage(r.get("round"))) if x)
                or "a new round"
            )
            when = _day(r.get("announced_at") or src.get("date") or "")
            return Hook(
                f"I saw that {company} raised {what} ({src.get('publisher') or 'news'}, {when}).",
                f"{src.get('publisher') or src.get('kind', '')}, {when}",
                src.get("url", ""),
            )
    path = data_dir / "news.json"
    if key and path.exists():
        for it in json.loads(path.read_text(encoding="utf-8")).get("items", []):
            if key in name_key(it.get("title", "")):
                when = _day(it.get("published", ""))
                return Hook(
                    f'I read "{it["title"]}" ({it["source"]}, {when}).',
                    f"{it['source']}, {when}",
                    it["url"],
                )
    return Hook(
        f"[hook: one specific, recent thing about {company or 'the company'}, "
        "with where and when you saw it]"
    )


def _stage(round_: str | None) -> str:
    return "" if not round_ or round_ == "round" else round_.replace("_", " ").title()


@dataclass
class Drafts:
    cover_letter: str
    email_subject: str
    email: str
    linkedin: str
    hook: Hook


def _proof(t: Tailored) -> list[str]:
    """The strongest bullet of the two best entries, as 'Project: bullet'."""
    entries = sorted(t.projects + t.experience, key=lambda p: -p.score)[:2]
    return [
        f"{p.entry.title or p.entry.org}: {p.bullets[0].text.replace('**', '')}"
        for p in entries
        if p.bullets
    ]


def draft(t: Tailored, bank: Bank, hook: Hook, style: WritingRules) -> Drafts:
    name = bank.person.name or "[your name]"
    company = t.jd.company or "[company]"
    title = t.jd.title or "[role]"
    cares = ", ".join(t.jd.priorities(3)) or "what the role needs"
    proof = _proof(t)
    summary = t.summary.replace("**", "")
    letter = "\n\n".join(
        [
            "Dear Hiring Manager,",
            f"I'm applying for the {title} role at {company}. {hook.text}",
            f"{summary}",
            f"Two pieces of my work match what you are asking for ({cares}):\n"
            + "\n".join(f"- {p}" for p in proof),
            f"I'd be glad to talk about how I can help {company}. My resume is attached.",
            f"Best regards,\n{name}",
        ]
    )
    first = summary.split(". ")[0].rstrip(".")
    email = "\n\n".join(
        [
            "Hi [name],",
            f"{hook.text} I'd like to be considered for the {title} role. About me: {first}.",
            proof[0] if proof else summary,
            "My resume is attached. Would you be open to a short call?",
            f"Thanks,\n{name}",
        ]
    )
    opener = f"{hook.text} " if hook.found else ""
    note = (
        f"Hi [name], {opener}I'm applying for {title} at {company}. {first}. Would love to connect."
    )
    if len(note) > LINKEDIN_LIMIT:
        note = f"Hi [name], I'm applying for {title} at {company}. {first}. Would love to connect."
    if len(note) > LINKEDIN_LIMIT:
        note = note[: LINKEDIN_LIMIT - 1].rsplit(" ", 1)[0] + "…"
    return Drafts(
        cover_letter=style.apply(letter),
        email_subject=f"{title}: {name}",
        email=style.apply(email),
        linkedin=style.apply(note),
        hook=hook,
    )


POLISH = """Rewrite this {kind} so it reads naturally. Keep every fact exactly; add NO number,
skill, tool, company fact or claim that is not in the text. Keep [brackets] as they are.
No em dashes or en dashes. {limit} Answer JSON: {{"text": string}}"""


def polish(d: Drafts, t: Tailored, bank: Bank, llm: LLM | None, style: WritingRules) -> list[str]:
    """Let an LLM smooth the cover letter and email, under the same fact check."""
    if not llm or not llm.enabled:
        return []
    facts = f"{bank.fact_text()}\n{d.hook.text}\n{t.jd.title} {t.jd.company}"
    refused = []
    for attr, kind, limit in (
        ("cover_letter", "cover letter", "Under 220 words."),
        ("email", "cold email", "Under 120 words."),
    ):
        answer = llm.json(POLISH.format(kind=kind, limit=limit), getattr(d, attr))
        text = (
            style.apply(str((answer or {}).get("text", "")).strip())
            if isinstance(answer, dict)
            else ""
        )
        bad = invented(text, facts) + style.problems(text)
        if text and not bad and text.count("[") >= getattr(d, attr).count("["):
            setattr(d, attr, text)
        elif text:
            refused.append(f"kept the plain {kind} ({', '.join(bad) or 'dropped a [bracket]'})")
    return refused
