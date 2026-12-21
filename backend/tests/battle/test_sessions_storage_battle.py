"""Sessions under real conditions: restarts, expiry, blocking."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

from dilovod.api.app import create_app
from dilovod.application.auth import Auth
from dilovod.domain.audit import SYSTEM, Role

from .battle_kit import PASSWORD, settings_for


def _signed_in(storage: Path, login: str = "admin") -> TestClient:
    client = TestClient(create_app(settings_for(storage)))
    assert client.post("/api/login", json={"login": login, "password": PASSWORD}).is_success
    return client


def test_session_survives_a_restart_or_update(
    committing_sessions: sessionmaker[Session], tmp_path: Path
) -> None:
    """By design: sessions live in the database, not in the program (03.11 «зайшло одразу»)."""
    Auth(committing_sessions).create_user("admin", PASSWORD, SYSTEM, Role.ADMIN)
    before = _signed_in(tmp_path)
    after = TestClient(create_app(settings_for(tmp_path)), cookies=before.cookies)
    assert after.get("/api/me").status_code == 200


def test_expired_session_is_refused(
    committing_sessions: sessionmaker[Session], tmp_path: Path
) -> None:
    Auth(committing_sessions).create_user("admin", PASSWORD, SYSTEM, Role.ADMIN)
    client = _signed_in(tmp_path)
    with committing_sessions.begin() as session:
        session.execute(text("UPDATE sessions SET expires_at = now() - interval '1 minute'"))
    assert client.get("/api/me").status_code == 401


def test_blocking_ends_the_open_session_at_once(
    committing_sessions: sessionmaker[Session], tmp_path: Path
) -> None:
    Auth(committing_sessions).create_user("admin", PASSWORD, SYSTEM, Role.ADMIN)
    Auth(committing_sessions).create_user("user", PASSWORD, SYSTEM, Role.USER)
    admin, user = _signed_in(tmp_path), _signed_in(tmp_path, "user")
    user_id = next(u["id"] for u in admin.get("/api/users").json() if u["login"] == "user")
    assert admin.post(f"/api/users/{user_id}/block").status_code == 204
    assert user.get("/api/me").status_code == 401


def test_a_successful_login_resets_the_failed_attempts(
    committing_sessions: sessionmaker[Session], tmp_path: Path
) -> None:
    """«5 failed attempts in a row»: a right password in between starts the count again."""
    Auth(committing_sessions).create_user("admin", PASSWORD, SYSTEM, Role.ADMIN)
    client = TestClient(create_app(settings_for(tmp_path)))

    def attempt(password: str) -> int:
        return client.post("/api/login", json={"login": "admin", "password": password}).status_code

    for _ in range(4):
        attempt("wrong")
    assert attempt(PASSWORD) == 200
    attempt("wrong")  # one typo after a good login
    assert attempt(PASSWORD) == 200
