"""Command-line entrance: what start.ps1, the panel and Dmytro run in the container.

Run as a real process (``python -m dilovod``) to catch what in-process tests miss:
exit codes, stdout vs stderr (a ``>`` redirect must get only the .toml), encoding.
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

from .battle_kit import PASSWORD


def _dilovod(
    *args: str, stdin: str = "", env: dict[str, str] | None = None
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(  # noqa: S603 (our own command)
        [sys.executable, "-m", "dilovod", *args],
        input=stdin,
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=300,
        env={**os.environ, **(env or {})},
        check=False,
    )


def test_create_user_reads_one_line_with_a_windows_bom(
    tmp_path: Path, committing_sessions: object
) -> None:
    """start.ps1 pipes the password; Windows may put a byte-order mark first."""
    env = {"DATABASE_URL": os.environ["TEST_DATABASE_URL"]}
    created = _dilovod("create-user", "panel", "--admin", stdin=f"﻿{PASSWORD}\r\n", env=env)
    assert created.returncode == 0, created.stderr
    reset = _dilovod("reset-password", "panel", stdin=f"﻿{PASSWORD}2\r\n", env=env)
    assert reset.returncode == 0, reset.stderr
