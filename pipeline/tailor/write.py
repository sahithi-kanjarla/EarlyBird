"""Optional LLM pass: reword the chosen bullets in the job's honest wording and write a
fresh summary. Every line is checked; a line that adds a number, skill or tool the
profile does not hold, or breaks a writing rule, is thrown away and the bank's own
wording stays. With no LLM configured this does nothing."""

from __future__ import annotations

from pipeline.llm import LLM
from pipeline.tailor.bank import Bank
from pipeline.tailor.checks import WritingRules, unsupported
from pipeline.tailor.select import Bullet, Tailored

SYSTEM = """You tailor a resume to one job. Rules:
- Use ONLY facts in the given bullets. Never add a number, skill, tool, employer or result.
- Reword a bullet to use the job's wording only when it honestly means the same thing.
- Start with an action verb. Keep each bullet about as long as the original.
- Summary: 1-2 lines, 25-40 words, the job's title and 1-2 of its key terms, one concrete
  proof point from the facts. No "passionate", "motivated", "seeking", "hardworking".
- No em dashes or en dashes.
Answer JSON: {"summary": string, "bullets": {"<number>": string}}"""


def _source(t: Tailored, b: Bullet) -> str:
    tech = next((p.entry.tech for p in t.experience + t.projects if p.entry.id == b.entry), [])
    return f"{b.original}\n{' '.join(tech)}"


def reword(t: Tailored, bank: Bank, llm: LLM | None, style: WritingRules) -> list[str]:
    """Apply the LLM's rewording in place. Returns notes on lines it refused."""
    if not llm or not llm.enabled:
        return []
    bullets = [b for p in t.experience + t.projects for b in p.bullets]
    listing = "\n".join(f"{i}. {b.text}" for i, b in enumerate(bullets))
    user = (
        f"Job: {t.jd.title} at {t.jd.company}\n"
        f"What it cares about: {', '.join(t.jd.priorities())}\n"
        f"Job description (trimmed):\n{t.jd.text[:3500]}\n\nCandidate: {bank.person.headline}\n"
        f"Current summary: {t.summary}\n\nBullets:\n{listing}"
    )
    answer = llm.json(SYSTEM, user)
    if not isinstance(answer, dict):
        return ["LLM gave no usable answer; kept the profile's wording"]
    refused = []
    for key, text in (answer.get("bullets") or {}).items():
        if not str(key).isdigit() or int(key) >= len(bullets) or not isinstance(text, str):
            continue
        b, text = bullets[int(key)], style.apply(text.strip())
        bad = unsupported(text, _source(t, b)) + style.problems(text)
        if bad or not text or len(text) > len(b.original) * 1.4 + 40:
            refused.append(f"kept original bullet ({', '.join(bad) or 'too long'})")
        else:
            b.text = text
    summary = style.apply(str(answer.get("summary") or "").strip())
    bad = unsupported(summary, f"{bank.fact_text()}\n{t.jd.title}") + style.problems(summary)
    if summary and not bad and len(summary.split()) <= 50:
        t.summary = summary
    elif summary:
        refused.append(f"kept the profile's summary ({', '.join(bad) or 'too long'})")
    return refused
