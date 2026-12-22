"""Login sessions (1.6.2, ADR-0034): how long each role stays signed in, and which device.

An admin can change users, read the audit log and restore copies, so a forgotten admin tab
is the most dangerous one: short limits. Everyone else works all day: one working day, and
an hour without a single click (lunch) ends it — signing in again takes seconds.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from dilovod.domain.audit import Role


@dataclass(frozen=True, slots=True)
class Limits:
    lifetime: timedelta  # from the sign-in, however busy
    idle: timedelta  # without a single request


ADMIN = Limits(lifetime=timedelta(hours=2), idle=timedelta(minutes=15))
EVERYONE = Limits(lifetime=timedelta(hours=12), idle=timedelta(hours=1))
LONGEST = max(ADMIN.lifetime, EVERYONE.lifetime)  # the cookie lives this long at most


def limits(role: Role) -> Limits:
    """The role the person has *now*: made admin → admin limits from the next click."""
    return ADMIN if role is Role.ADMIN else EVERYONE


def is_alive(role: Role, started: datetime, last_seen: datetime, now: datetime) -> bool:
    rule = limits(role)
    return now - started < rule.lifetime and now - last_seen < rule.idle


# A session belongs to the PC it was opened on (1.6.4, ADR-0036). The department's network is
# cable only with fixed addresses, so another address = another PC (a copied cookie).
# Soft for the pilot: a request from another address is only marked (audit log, ⚠ in «Сеанси»);
# True ends the session at once — switch when the pilot's data show no false alarms.
STRICT_IP = False


def ip_differs(session_ip: str | None, request_ip: str | None) -> bool:
    """Opened without an address («—», on the server past the relay): not bound to one.
    Opened with one: any other address, or none at all, differs."""
    return session_ip is not None and request_ip != session_ip


def device(user_agent: str) -> str:
    """«Edge · Windows» from the browser's User-Agent; only to tell sessions apart."""
    ua = user_agent.lower()
    browser = next(
        (name for key, name in _BROWSERS if key in ua),
        "Браузер" if ua else "Невідомо",
    )
    system = next((name for key, name in _SYSTEMS if key in ua), "")
    return f"{browser} · {system}" if system else browser


# order matters: Edge and Opera also say «chrome», Chrome also says «safari»
_BROWSERS = (
    ("edg/", "Edge"),
    ("opr/", "Opera"),
    ("firefox/", "Firefox"),
    ("chrome/", "Chrome"),
    ("safari/", "Safari"),
)
_SYSTEMS = (
    ("windows", "Windows"),
    ("android", "Android"),
    ("iphone", "iPhone"),
    ("ipad", "iPad"),
    ("mac os", "macOS"),
    ("linux", "Linux"),
)
