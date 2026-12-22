"""Settings read from the environment (and `.env`, if present).

Nothing here is required: the pipeline runs with an empty `.env`.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

VERSION = "0.1.0"
ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
CACHE_DIR = ROOT / ".cache"


@dataclass(frozen=True)
class Settings:
    contact: str = ""  # optional; added to the User-Agent when set
    llm_base_url: str = ""  # any OpenAI-compatible endpoint
    llm_model: str = ""
    llm_api_key: str = ""
    llm_fallback_base_url: str = ""  # optional second provider, tried when the first fails
    llm_fallback_model: str = ""
    llm_fallback_api_key: str = ""
    region: str = "india"  # which jobs the feed keeps: "india" (in India or open to it) or "all"

    @property
    def user_agent(self) -> str:
        """`JobScoop/<version>`, plus `(+contact)` when JOBSCOOP_CONTACT is set."""
        base = f"JobScoop/{VERSION}"
        return f"{base} (+{self.contact})" if self.contact else base

    @property
    def llm_enabled(self) -> bool:
        return bool(self.llm_base_url and self.llm_model)


def load_settings(env_file: Path | None = None) -> Settings:
    load_dotenv(env_file or ROOT / ".env", override=False)
    return Settings(
        # EARLYBIRD_CONTACT is the name used before the rename; still read so old setups work.
        contact=(os.getenv("JOBSCOOP_CONTACT") or os.getenv("EARLYBIRD_CONTACT", "")).strip(),
        llm_base_url=os.getenv("LLM_BASE_URL", "").strip(),
        llm_model=os.getenv("LLM_MODEL", "").strip(),
        llm_api_key=os.getenv("LLM_API_KEY", "").strip(),
        llm_fallback_base_url=os.getenv("LLM_FALLBACK_BASE_URL", "").strip(),
        llm_fallback_model=os.getenv("LLM_FALLBACK_MODEL", "").strip(),
        llm_fallback_api_key=os.getenv("LLM_FALLBACK_API_KEY", "").strip(),
        region=os.getenv("JOBSCOOP_REGION", "").strip().lower() or "india",
    )
