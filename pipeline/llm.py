"""The one LLM client (PRD 4): any OpenAI-compatible chat API, from config.

Provider, model and key come from `.env` (LLM_BASE_URL, LLM_MODEL, LLM_API_KEY), with an
optional second provider tried when the first fails (LLM_FALLBACK_BASE_URL, ...). No
provider is hardcoded. Answers are cached on disk by a hash of the request, so a rerun
costs nothing. Everything that calls this must work when it returns None.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx

from pipeline.config import Settings


@dataclass(frozen=True)
class Provider:
    base_url: str
    model: str
    api_key: str = ""


class LLM:
    def __init__(
        self,
        providers: list[Provider],
        cache_dir: Path | None = None,
        transport: httpx.BaseTransport | None = None,
        timeout: float = 60.0,
    ):
        self.providers = [p for p in providers if p.base_url and p.model]
        self.cache_dir = cache_dir
        self._http = httpx.Client(timeout=timeout, transport=transport)
        self.calls = 0  # requests actually sent (cache hits not counted)

    @property
    def enabled(self) -> bool:
        return bool(self.providers)

    def close(self) -> None:
        self._http.close()

    def json(self, system: str, user: str, max_tokens: int = 1500) -> Any | None:
        """Ask for a JSON answer. Returns the parsed JSON, or None if every provider fails."""
        key = hashlib.sha256(json.dumps([system, user]).encode()).hexdigest()[:24]
        cached = self._cache_get(key)
        if cached is not None:
            return cached
        for p in self.providers:
            text = self._ask(p, system, user, max_tokens)
            data = parse_json(text) if text else None
            if data is not None:
                self._cache_put(key, data)
                return data
        return None

    def _ask(self, p: Provider, system: str, user: str, max_tokens: int) -> str | None:
        headers = {"Authorization": f"Bearer {p.api_key}"} if p.api_key else {}
        body = {
            "model": p.model,
            "temperature": 0,
            "max_tokens": max_tokens,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        }
        try:
            self.calls += 1
            r = self._http.post(
                p.base_url.rstrip("/") + "/chat/completions", json=body, headers=headers
            )
            r.raise_for_status()
            return r.json()["choices"][0]["message"]["content"]
        except (httpx.HTTPError, KeyError, IndexError, ValueError):
            return None

    def _cache_get(self, key: str) -> Any | None:
        if not self.cache_dir:
            return None
        f = self.cache_dir / f"{key}.json"
        return json.loads(f.read_text(encoding="utf-8")) if f.exists() else None

    def _cache_put(self, key: str, data: Any) -> None:
        if self.cache_dir:
            self.cache_dir.mkdir(parents=True, exist_ok=True)
            (self.cache_dir / f"{key}.json").write_text(json.dumps(data), encoding="utf-8")


FENCE = re.compile(r"```(?:json)?\s*(.*?)```", re.S)


def parse_json(text: str) -> Any | None:
    """JSON from a model answer, tolerating ```json fences and text around it."""
    m = FENCE.search(text)
    if m:
        text = m.group(1)
    for start, end in (("[", "]"), ("{", "}")):
        i, j = text.find(start), text.rfind(end)
        if i != -1 and j > i:
            try:
                return json.loads(text[i : j + 1])
            except ValueError:
                continue
    return None


def from_settings(settings: Settings, cache_dir: Path | None = None) -> LLM:
    providers = [Provider(settings.llm_base_url, settings.llm_model, settings.llm_api_key)]
    if settings.llm_fallback_base_url:
        providers.append(
            Provider(
                settings.llm_fallback_base_url,
                settings.llm_fallback_model,
                settings.llm_fallback_api_key,
            )
        )
    return LLM(providers, cache_dir=cache_dir)
