"""Settings from environment variables (.env in development, the container on the server)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True, slots=True)
class Settings:
    database_url: str
    secure_cookies: bool  # False only on a developer's machine without HTTPS
    log_dir: Path | None = None  # None: log to stdout only (development, tests)
    log_level: str = "INFO"

    @classmethod
    def from_env(cls) -> Settings:
        url = os.environ.get("DATABASE_URL")
        if not url:
            raise RuntimeError("DATABASE_URL is not set (copy .env.example to .env)")
        return cls(
            database_url=url,
            secure_cookies=os.environ.get("SECURE_COOKIES", "true").lower() != "false",
            log_dir=Path(d) if (d := os.environ.get("LOG_DIR")) else None,
            log_level=os.environ.get("LOG_LEVEL", "INFO"),
        )
