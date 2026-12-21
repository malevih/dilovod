from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from dilovod.domain.audit import Role
from dilovod.domain.sessions import device, is_alive, limits

NOW = datetime(2026, 11, 12, 10, 0, tzinfo=UTC)


def test_the_admin_has_the_short_limits_everyone_else_a_working_day() -> None:
    assert limits(Role.ADMIN).lifetime == timedelta(hours=2)
    assert limits(Role.ADMIN).idle == timedelta(minutes=15)
    for role in (Role.CHIEF, Role.USER):
        assert limits(role).lifetime == timedelta(hours=12)
        assert limits(role).idle == timedelta(hours=1)


@pytest.mark.parametrize(
    ("role", "started", "idle", "alive"),
    [
        (Role.ADMIN, timedelta(minutes=30), timedelta(minutes=14), True),
        (Role.ADMIN, timedelta(minutes=30), timedelta(minutes=15), False),
        (Role.ADMIN, timedelta(hours=2), timedelta(0), False),  # busy, but 2 hours are over
        (Role.USER, timedelta(hours=3), timedelta(minutes=59), True),
        (Role.USER, timedelta(hours=3), timedelta(hours=1), False),  # lunch
        (Role.CHIEF, timedelta(hours=11, minutes=59), timedelta(0), True),
        (Role.CHIEF, timedelta(hours=12), timedelta(0), False),
    ],
)
def test_is_alive(role: Role, started: timedelta, idle: timedelta, alive: bool) -> None:
    assert is_alive(role, NOW - started, NOW - idle, NOW) is alive


EDGE = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0"
)
CHROME_ANDROID = (
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/130.0.0.0 Mobile Safari/537.36"
)

FIREFOX_LINUX = "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0"


@pytest.mark.parametrize(
    ("user_agent", "shown"),
    [
        (EDGE, "Edge · Windows"),
        (CHROME_ANDROID, "Chrome · Android"),
        (
            "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0",
            "Firefox · Linux",
        ),
        ("python-httpx/0.27", "Браузер"),
        ("", "Невідомо"),
    ],
)
def test_device(user_agent: str, shown: str) -> None:
    assert device(user_agent) == shown
