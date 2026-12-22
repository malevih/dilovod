"""A session is bound to the address of its sign-in (1.6.4, ADR-0036), through the API and a
real database. Soft for the pilot: another address is marked (audit log, ⚠ in «Сеанси»),
the session goes on; ``STRICT_IP`` ends it."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

from dilovod.api.app import create_app
from dilovod.api.deps import COOKIE
from dilovod.application import auth as auth_module
from dilovod.application.auth import Auth
from dilovod.domain.audit import SYSTEM, Actor, Role

from .battle_kit import PASSWORD, settings_for

HOME = "10.0.0.5"  # the PC of the sign-in
OTHER = "10.0.0.7"  # another PC with a copied cookie
UNKNOWN = "testclient"  # not an address: «—», as on the server past the relay


@pytest.fixture
def anna(committing_sessions: sessionmaker[Session]) -> None:
    Auth(committing_sessions).create_user("anna", PASSWORD, SYSTEM, Role.USER, "Шевченко", "Анна")
    Auth(committing_sessions).create_user("root", PASSWORD, SYSTEM, Role.ADMIN, "Адмін", "Г")


def _from(tmp_path: Path, host: str, token: str | None = None) -> TestClient:
    client = TestClient(create_app(settings_for(tmp_path)), client=(host, 50000))
    if token:
        client.cookies.set(COOKIE, token)
    return client


def _sign_in(tmp_path: Path, host: str, login: str = "anna") -> str:
    client = _from(tmp_path, host)
    assert client.post("/api/login", json={"login": login, "password": PASSWORD}).is_success
    token = client.cookies.get(COOKIE)
    assert token
    return token


def _marks(sessions: sessionmaker[Session]) -> list[tuple[str | None, str]]:
    with sessions.begin() as session:
        rows = session.execute(
            text(
                "SELECT ip, details FROM audit_log WHERE action = 'session_ip_changed' ORDER BY id"
            )
        ).all()
    return [(r.ip, r.details) for r in rows]


def test_same_address_is_quiet(
    anna: None, committing_sessions: sessionmaker[Session], tmp_path: Path
) -> None:
    token = _sign_in(tmp_path, HOME)
    me = _from(tmp_path, HOME, token)
    assert me.get("/api/me").status_code == 200
    assert me.get("/api/me").status_code == 200
    assert _marks(committing_sessions) == []
    [row] = me.get("/api/sessions").json()
    assert row["ip"] == HOME
    assert row["ip_changed"] is False


def test_another_address_is_marked_once_and_shown(
    anna: None, committing_sessions: sessionmaker[Session], tmp_path: Path
) -> None:
    token = _sign_in(tmp_path, HOME)
    thief = _from(tmp_path, OTHER, token)
    for _ in range(3):  # soft: the session goes on
        assert thief.get("/api/me").status_code == 200
    assert _marks(committing_sessions) == [(OTHER, f"вхід з {HOME}, запит з {OTHER}")]

    # back home and away again: a new address each time → a new line, not one per request
    assert _from(tmp_path, HOME, token).get("/api/me").status_code == 200
    assert _from(tmp_path, UNKNOWN, token).get("/api/me").status_code == 200
    assert _marks(committing_sessions)[1:] == [(None, f"вхід з {HOME}, запит з —")]

    [row] = _from(tmp_path, HOME, token).get("/api/sessions").json()
    assert row["ip"] == HOME
    assert row["ip_changed"] is True
    assert row["other_ip"] is None  # the last other address: «—»

    root = _from(tmp_path, HOME, _sign_in(tmp_path, HOME, "root"))
    log = root.get("/api/audit").json()
    labels = {e["action_label"] for e in log if e["action"] == "session_ip_changed"}
    assert labels == {"Запит з іншої адреси"}


def test_session_without_address_is_not_bound(
    anna: None, committing_sessions: sessionmaker[Session], tmp_path: Path
) -> None:
    token = _sign_in(tmp_path, UNKNOWN)  # signed in on the server past the relay
    assert _from(tmp_path, OTHER, token).get("/api/me").status_code == 200
    assert _marks(committing_sessions) == []


def test_live_stream_is_checked(
    anna: None, committing_sessions: sessionmaker[Session], tmp_path: Path
) -> None:
    token = _sign_in(tmp_path, HOME)
    auth = Auth(committing_sessions)
    # what /api/events asks for (touch=False): the same check, the session stays idle
    assert auth.user(token, touch=False, client=Actor("", None, OTHER, "")) is not None
    assert [ip for ip, _ in _marks(committing_sessions)] == [OTHER]


def test_strict_ends_the_session(
    anna: None,
    committing_sessions: sessionmaker[Session],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(auth_module, "STRICT_IP", True)
    token = _sign_in(tmp_path, HOME)
    assert _from(tmp_path, OTHER, token).get("/api/me").status_code == 401
    assert _from(tmp_path, HOME, token).get("/api/me").status_code == 401  # ended for good
    [(ip, details)] = _marks(committing_sessions)
    assert ip == OTHER
    assert details.endswith("сеанс завершено")
