"""Keeps search APIs inside their free allowance: a cap per run, day and month.

Counts live in `data/state/posts_state.json` on the `data` branch. A search is counted
before it is sent, so a failed or interrupted request can never be spent twice.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path


@dataclass(frozen=True)
class Caps:
    month: int
    day: int
    run: int


@dataclass
class Budget:
    caps: dict[str, Caps]
    used: dict[str, dict[str, int]] = field(default_factory=dict)  # source -> period -> count
    turn: dict[str, int] = field(default_factory=dict)  # source -> next query to send
    _run: dict[str, int] = field(default_factory=dict)

    @classmethod
    def load(cls, path: Path, caps: dict[str, dict]) -> Budget:
        data: dict = {}
        if path.exists():
            # An unreadable file must stop the run: starting from zero could overspend.
            data = json.loads(path.read_text(encoding="utf-8"))
        return cls(
            caps={k: Caps(**v) for k, v in caps.items()},
            used=data.get("used", {}),
            turn=data.get("turn", {}),
        )

    def spend(self, source: str, now: datetime) -> bool:
        """Take one search from the allowance. False when any cap is reached."""
        cap = self.caps.get(source)
        if not cap:
            return False
        month, day = f"{now:%Y-%m}", f"{now:%Y-%m-%d}"
        old = self.used.get(source, {})
        used = {p: old.get(p, 0) for p in (month, day)}  # older periods are forgotten
        if used[month] >= cap.month or used[day] >= cap.day or self._run.get(source, 0) >= cap.run:
            return False
        self.used[source] = {p: n + 1 for p, n in used.items()}
        self._run[source] = self._run.get(source, 0) + 1
        return True

    def next_turn(self, source: str, total: int) -> int:
        """Index of the next query, going round all of them."""
        i = self.turn.get(source, 0) % max(1, total)
        self.turn[source] = i + 1
        return i

    def left(self, source: str, now: datetime) -> int:
        cap = self.caps.get(source)
        return cap.month - self.used.get(source, {}).get(f"{now:%Y-%m}", 0) if cap else 0

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"used": self.used, "turn": self.turn}), encoding="utf-8")
        tmp.replace(path)
