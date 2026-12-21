"""Helpers of the battle tests (fixtures are in conftest.py).

Battle tests: every way into dilovod, fed what real people really feed it.

Unit tests check one part at a time; these go through the whole entrance (API,
CLI, real uvicorn) with realistic and hostile input. A known
bug is a strict ``xfail`` pointing at the plan item that fixes it: CI stays
green, and the day the fix lands the test must flip to a pass.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from dilovod.api.settings import Settings

PASSWORD = "correct horse battery"  # noqa: S105 (test user)


def known_bug(plan_item: str) -> pytest.MarkDecorator:
    """A bug found on 03.11 that is not fixed yet; the reason names the fix."""
    return pytest.mark.xfail(strict=True, reason=f"known bug, fixed by plan-1.2.md {plan_item}")


def settings_for(storage: Path | None = None) -> Settings:
    return Settings(database_url=os.environ["TEST_DATABASE_URL"], secure_cookies=False)
