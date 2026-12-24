"""robots.txt rules as RFC 9309 defines them (the way Google and most crawlers read them).

Python's `urllib.robotparser` differs in ways that let a crawler fetch what a site
forbids: a blank line ends its rule group, so in

    User-agent: *
    Allow: /jobs

    Disallow: /

it ignores the `Disallow: /` (Zoho Recruit's robots.txt is written this way). It also
takes the first matching rule instead of the most specific one, and reads `*` and `$`
literally. Here:

- a group is one or more `User-agent` lines and the rules after them; blank lines and
  comments do not end it;
- the groups naming our product token apply (case-insensitive), all of them merged;
  without one, the `*` groups; without either, everything is allowed;
- the longest matching rule wins, and `Allow` wins a tie;
- an empty `Allow` or `Disallow` says nothing, but it still ends the list of `User-agent` lines
  above it: "User-agent: *", "Disallow:", "User-agent: AhrefsBot", "Disallow: /" blocks only the
  second one;
- `*` matches any characters and a trailing `$` anchors the end;
- `/robots.txt` itself is always allowed.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from urllib.parse import urlparse


@dataclass
class Rules:
    groups: list[tuple[set[str], list[tuple[bool, str]]]] = field(default_factory=list)

    @classmethod
    def parse(cls, text: str) -> Rules:
        rules = cls()
        agents: set[str] = set()
        body: list[tuple[bool, str]] = []
        has_rules = False
        for raw in text.splitlines():
            line = raw.split("#", 1)[0].strip()
            key, sep, value = line.partition(":")
            if not sep:
                continue
            key, value = key.strip().lower(), value.strip()
            if key == "user-agent":
                if has_rules:  # a user-agent line after rules starts a new group
                    rules.groups.append((agents, body))
                    agents, body, has_rules = set(), [], False
                agents.add(value.lower())
            elif key in ("allow", "disallow") and agents:
                has_rules = True
                if value:
                    body.append((key == "allow", value))
        if agents:
            rules.groups.append((agents, body))
        return rules

    def _rules_for(self, user_agent: str) -> list[tuple[bool, str]]:
        token = re.split(r"[/\s]", user_agent.strip(), maxsplit=1)[0].lower()
        mine = [r for agents, body in self.groups if token in agents for r in body]
        if mine or any(token in agents for agents, _ in self.groups):
            return mine
        return [r for agents, body in self.groups if "*" in agents for r in body]

    def can_fetch(self, user_agent: str, url: str) -> bool:
        parts = urlparse(url)
        path = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
        if parts.path == "/robots.txt":
            return True
        best_len, allowed = -1, True
        for allow, pattern in self._rules_for(user_agent):
            longer = len(pattern) > best_len or (len(pattern) == best_len and allow)
            if longer and _matches(pattern, path):
                best_len, allowed = len(pattern), allow
        return allowed


def _matches(pattern: str, path: str) -> bool:
    anchored = pattern.endswith("$")
    body = pattern[:-1] if anchored else pattern
    regex = "".join(".*" if ch == "*" else re.escape(ch) for ch in body)
    return re.match(regex + ("$" if anchored else ""), path) is not None
