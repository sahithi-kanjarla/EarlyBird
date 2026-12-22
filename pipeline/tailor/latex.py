"""Turn the picked content into LaTeX inside the user's own template.

Everything in the template above the first `\\section*` (packages, margins, macros and
the header) is kept byte for byte; only the sections are written. The template must
define `\\entry{org}{dates}{role}{location}` and `\\link{url}{text}` (see
profile.example/resume-template.tex)."""

from __future__ import annotations

import re

from pipeline.tailor.select import Picked, Tailored

SPECIALS = {
    "\\": r"\textbackslash{}",
    "&": r"\&",
    "%": r"\%",
    "$": r"\$",
    "#": r"\#",
    "_": r"\_",
    "{": r"\{",
    "}": r"\}",
    "~": r"\textasciitilde{}",
    "^": r"\textasciicircum{}",
}
SPECIAL_RE = re.compile("|".join(re.escape(k) for k in SPECIALS))


def escape(text: str) -> str:
    """Escape LaTeX specials; keep `--` (date ranges) and turn **x** into bold."""
    text = SPECIAL_RE.sub(lambda m: SPECIALS[m.group(0)], text)
    text = text.replace("₹", r"Rs.~")
    return re.sub(r"\*\*(.+?)\*\*", r"\\textbf{\1}", text)


def split_template(template: str) -> tuple[str, str]:
    """(preamble and header, closing). Raises if the template has no sections."""
    first = re.search(r"(?m)^[ \t]*\\section\*", template)  # not one inside a comment
    start = first.start() if first else -1
    end = template.rfind("\\end{document}")
    if start < 0 or end < 0:
        raise ValueError("template needs at least one \\section* and \\end{document}")
    head = template[:start]
    head = head[: head.rfind("\n") + 1] if "\n" in head else head
    head = re.sub(r"(?m)^%[^\n]*\n(?=\s*\Z)", "", head)  # a dangling "% --- SUMMARY" comment
    return head, template[end:]


def _items(lines: list[str]) -> str:
    body = "\n".join(f"    \\item {escape(b)}" for b in lines)
    return f"\\begin{{itemize}}\n{body}\n\\end{{itemize}}"


def _experience(p: Picked) -> str:
    e = p.entry
    head = f"\\entry{{{escape(e.org)}}}{{{e.dates}}}{{{escape(e.role)}}}{{{escape(e.location)}}}"
    return f"{head}\n{_items([b.text for b in p.bullets])}"


def _project(p: Picked, tech_shown: int = 4) -> str:
    e = p.entry
    name = escape(e.title + (f" -- {e.tagline}" if e.tagline else ""))
    note = f" ({escape(e.note)})" if e.note else ""
    hit = [
        t
        for t in e.tech
        if any(m.lower() in t.lower() or t.lower() in m.lower() for m in p.matched)
    ]
    first = hit + [t for t in e.tech if t not in hit]
    tech = ", ".join(escape(t) for t in dict.fromkeys(first[:tech_shown]))
    links = "".join(
        f"\n\\;|\\; \\link{{{url}}}{{{label}}}"
        for key, label in (("live", "Live Demo"), ("github", "GitHub"))
        if (url := e.links.get(key))
    )
    head = f"\\textbf{{{name}}}{note}\n\\hfill \\textit{{{tech}}}{links}"
    return f"{head}\n{_items([b.text for b in p.bullets])}"


def sections(t: Tailored, bank_education: list, projects_first: bool = False) -> str:
    out = [f"\\section*{{Summary}}\n{escape(t.summary)}\n"]
    if bank_education:
        rows = []
        for e in bank_education:
            rows.append(
                f"\\textbf{{{escape(e.degree)}}} \\hfill \\textbf{{{e.dates}}}\\\\\n"
                f"{escape(e.school)} \\hfill {escape(e.detail)}"
            )
        out.append("\\section*{Education}\n" + "\n\n".join(rows) + "\n")
    if t.skills:
        lines = [
            f"\\textbf{{{escape(g)}:}} {', '.join(escape(s) for s in items)}"
            for g, items in t.skills
        ]
        out.append("\\section*{Technical Skills}\n" + "\\\\\n".join(lines) + "\n")
    exp = "\\section*{Experience}\n" + "\n\n".join(_experience(p) for p in t.experience) + "\n"
    proj = "\\section*{Projects}\n" + "\n\n".join(_project(p) for p in t.projects) + "\n"
    blocks = [proj, exp] if projects_first else [exp, proj]
    out += [
        b
        for b, items in zip(
            blocks,
            ([t.projects, t.experience] if projects_first else [t.experience, t.projects]),
            strict=True,
        )
        if items
    ]
    if t.achievements:
        out.append(
            "\\section*{Leadership \\& Achievements}\n"
            + _items([b.text for b in t.achievements])
            + "\n"
        )
    return "\n".join(out)


def render(template: str, t: Tailored, education: list) -> str:
    head, tail = split_template(template)
    projects_first = bool(t.projects and t.experience) and t.projects[0].score > 1.5 * max(
        p.score for p in t.experience
    )
    return f"{head}{sections(t, education, projects_first)}\n{tail}"
