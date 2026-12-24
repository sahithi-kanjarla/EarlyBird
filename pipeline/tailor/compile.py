"""Compile .tex to PDF with whatever LaTeX engine is installed, and count the pages.

Tectonic is preferred (small, fetches packages itself); pdflatex works too. With no
engine the .tex is still written and the page check is skipped (and says so)."""

from __future__ import annotations

import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

ENGINES = (
    ("tectonic", ["tectonic", "--keep-logs", "--chatter", "minimal", "main.tex"]),
    ("pdflatex", ["pdflatex", "-interaction=nonstopmode", "-halt-on-error", "main.tex"]),
)


@dataclass
class Compiled:
    engine: str | None
    pdf: bytes | None
    pages: int | None
    error: str = ""
    full: float | None = None  # how much of the last page is used, 0 to 1


# Asks LaTeX how far down the last page it got. It prints to the log only, so the PDF is the same.
FILL = r"\par\typeout{JOBSCOOP-FILL \the\pagetotal\space\the\pagegoal}"


def read_fill(log: str) -> float | None:
    m = re.search(r"JOBSCOOP-FILL ([\d.]+)pt ([\d.]+)pt", log)
    return min(1.0, float(m[1]) / float(m[2])) if m and float(m[2]) else None


def find_engine() -> tuple[str, list[str]] | None:
    return next(((n, cmd) for n, cmd in ENGINES if shutil.which(cmd[0])), None)


def count_pages(pdf: bytes) -> int | None:
    """Page count from the PDF's page tree, when it is not compressed (fallback only)."""
    counts = [int(n) for n in re.findall(rb"/Type\s*/Pages\b[^>]*?/Count\s+(\d+)", pdf)]
    return max(counts) if counts else None


def _log_error(log: str) -> str:
    lines = [ln for ln in log.splitlines() if ln.startswith("!")]
    return lines[0][:200] if lines else log.strip()[-300:]


def compile_tex(tex: str, timeout: int = 90) -> Compiled:
    engine = find_engine()
    if not engine:
        return Compiled(None, None, None, "no LaTeX engine installed (tectonic or pdflatex)")
    name, cmd = engine
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        body, end, rest = tex.rpartition("\\end{document}")
        (work / "main.tex").write_text(f"{body}{FILL}\n{end}{rest}", encoding="utf-8")
        try:
            run = subprocess.run(cmd, cwd=work, capture_output=True, text=True, timeout=timeout)
        except subprocess.TimeoutExpired:
            return Compiled(name, None, None, f"{name} timed out")
        pdf_path = work / "main.pdf"
        if run.returncode != 0 or not pdf_path.exists():
            log = (
                (work / "main.log").read_text(errors="ignore")
                if (work / "main.log").exists()
                else run.stdout + run.stderr
            )
            return Compiled(name, None, None, _log_error(log))
        pdf = pdf_path.read_bytes()
        log = (work / "main.log").read_text(errors="ignore") if (work / "main.log").exists() else ""
        m = re.search(r"Output written on \S+ \((\d+) pages?", log + run.stdout + run.stderr)
        pages = int(m.group(1)) if m else count_pages(pdf)
        return Compiled(name, pdf, pages, full=read_fill(log + run.stdout))
