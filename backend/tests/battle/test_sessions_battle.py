"""«Активні сеанси» and the limits by role (1.6.2, ADR-0034) through the API and a real
database: the clock is moved by rewriting the session's times, as with the idle test of 1.2.1."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

from dilovod.api.app import create_app
from dilovod.application.auth import Auth
from dilovod.domain.audit import SYSTEM, Role

from .battle_kit import PASSWORD, settings_for

EDGE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36 Edg/130.0"
FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0"


@pytest.fixture
def people(committing_sessions: sessionmaker[Session]) -> None:
    auth = Auth(committing_sessions)
    auth.create_user("root", PASSWORD, SYSTEM, Role.ADMIN, "Адмін", "Головний")
    auth.create_user("boss", PASSWORD, SYSTEM, Role.CHIEF, "Мельник", "Андрій")
    auth.create_user("anna", PASSWORD, SYSTEM, Role.USER, "Шевченко", "Анна")
    auth.create_user("ivan", PASSWORD, SYSTEM, Role.USER, "Бондар", "Іван")


def _signed_in(tmp_path: Path, login: str, browser: str = EDGE) -> TestClient:
    client = TestClient(create_app(settings_for(tmp_path)), headers={"User-Agent": browser})
    assert client.post("/api/login", json={"login": login, "password": PASSWORD}).is_success
    return client


def _age(sessions: sessionmaker[Session], login: str, started: str, idle: str) -> None:
    """Make the person's sessions «started» ago and unused for «idle» (PostgreSQL intervals)."""
    with sessions.begin() as session:
        session.execute(
            text(
                "UPDATE sessions SET created_at = now() - CAST(:started AS interval),"
                " last_seen_at = now() - CAST(:idle AS interval)"
                " WHERE user_id = (SELECT id FROM users WHERE login = :login)"
            ),
            {"started": started, "idle": idle, "login": login},
        )


# --- limits by role ---------------------------------------------------------------------


@pytest.mark.parametrize(
    ("login", "started", "idle", "status"),
    [
        ("root", "30 minutes", "14 minutes", 200),
        ("root", "30 minutes", "16 minutes", 401),  # the admin: 15 minutes without a click
        ("root", "2 hours 1 minute", "0 minutes", 401),  # …and 2 hours however busy
        ("boss", "3 hours", "59 minutes", 200),
        ("boss", "3 hours", "61 minutes", 401),  # lunch: sign in again
        ("anna", "11 hours 50 minutes", "0 minutes", 200),
        ("anna", "12 hours 1 minute", "0 minutes", 401),
        ("anna", "2 hours", "61 minutes", 401),
    ],
)
def test_limits_by_role(
    people: None,
    committing_sessions: sessionmaker[Session],
    tmp_path: Path,
    login: str,
    started: str,
    idle: str,
    status: int,
) -> None:
    client = _signed_in(tmp_path, login)
    _age(committing_sessions, login, started, idle)
    assert client.get("/api/me").status_code == status


def test_a_session_in_use_is_marked_used_again(
    people: None, committing_sessions: sessionmaker[Session], tmp_path: Path
) -> None:
    client = _signed_in(tmp_path, "anna")
    _age(committing_sessions, "anna", "1 hour", "59 minutes")
    assert client.get("/api/me").status_code == 200
    with committing_sessions.begin() as session:
        fresh = session.scalar(
            text("SELECT bool_and(now() - last_seen_at < interval '1 minute') FROM sessions")
        )
    assert fresh


def test_made_admin_gets_the_admin_limits_at_the_next_click(
    people: None, committing_sessions: sessionmaker[Session], tmp_path: Path
) -> None:
    """An admin is made on the server (the panel), while the person may be signed in."""
    anna = _signed_in(tmp_path, "anna")
    _age(committing_sessions, "anna", "1 hour", "20 minutes")
    assert anna.get("/api/me").status_code == 200  # a user: fine for an hour
    with committing_sessions.begin() as session:
        session.execute(text("UPDATE users SET role = 'admin' WHERE login = 'anna'"))
    _age(committing_sessions, "anna", "1 hour", "20 minutes")
    assert anna.get("/api/me").status_code == 401  # now an admin: over 15 minutes


# --- «Мої сеанси» -----------------------------------------------------------------------


def test_my_sessions_show_the_browser_and_which_one_is_this(people: None, tmp_path: Path) -> None:
    pc, laptop = _signed_in(tmp_path, "anna", EDGE), _signed_in(tmp_path, "anna", FIREFOX)
    _signed_in(tmp_path, "ivan")  # somebody else's: never listed
    mine = pc.get("/api/sessions").json()
    assert [(s["device"], s["current"]) for s in mine] == [
        ("Firefox · Windows", False),  # the newest first
        ("Edge · Windows", True),
    ]
    assert laptop.get("/api/sessions").json()[0]["current"] is True


def test_ended_sessions_are_not_listed(
    people: None, committing_sessions: sessionmaker[Session], tmp_path: Path
) -> None:
    pc = _signed_in(tmp_path, "anna")
    _signed_in(tmp_path, "anna", FIREFOX)
    with committing_sessions.begin() as session:  # the Firefox one: idle for 2 hours
        session.execute(
            text(
                "UPDATE sessions SET last_seen_at = now() - interval '2 hours'"
                " WHERE user_agent LIKE '%Firefox%'"
            )
        )
    assert [s["device"] for s in pc.get("/api/sessions").json()] == ["Edge · Windows"]


def test_close_one_of_mine_and_then_all_the_others(people: None, tmp_path: Path) -> None:
    pc = _signed_in(tmp_path, "anna", EDGE)
    laptop = _signed_in(tmp_path, "anna", FIREFOX)
    phone = _signed_in(tmp_path, "anna", FIREFOX)
    ivan = _signed_in(tmp_path, "ivan")
    laptop_id = next(s["id"] for s in laptop.get("/api/sessions").json() if s["current"])
    assert pc.delete(f"/api/sessions/{laptop_id}").status_code == 204
    assert laptop.get("/api/me").status_code == 401
    assert pc.delete(f"/api/sessions/{laptop_id}").status_code == 404  # already gone

    assert pc.post("/api/sessions/close-others").json() == {"closed": 1}
    assert phone.get("/api/me").status_code == 401
    assert pc.get("/api/me").status_code == 200  # this one stays
    assert ivan.get("/api/me").status_code == 200  # nobody else is touched


def test_nobody_closes_somebody_elses_session_but_the_admin(people: None, tmp_path: Path) -> None:
    anna, ivan, boss = (_signed_in(tmp_path, n) for n in ("anna", "ivan", "boss"))
    ivan_session = ivan.get("/api/sessions").json()[0]["id"]
    assert anna.delete(f"/api/sessions/{ivan_session}").status_code == 404  # not hers
    ivan_id = ivan.get("/api/me").json()["id"]
    assert boss.get(f"/api/users/{ivan_id}/sessions").status_code == 403  # a керівник: no
    assert boss.post(f"/api/users/{ivan_id}/sessions/close-all").status_code == 403
    assert ivan.get("/api/me").status_code == 200


def test_the_admin_closes_one_or_all_and_the_audit_log_says_so(
    people: None, tmp_path: Path
) -> None:
    root = _signed_in(tmp_path, "root")
    first, second = _signed_in(tmp_path, "ivan", EDGE), _signed_in(tmp_path, "ivan", FIREFOX)
    ivan_id = next(u["id"] for u in root.get("/api/users").json() if u["login"] == "ivan")
    sessions = root.get(f"/api/users/{ivan_id}/sessions").json()
    assert [s["current"] for s in sessions] == [False, False]  # neither is the admin's
    assert root.delete(f"/api/users/{ivan_id}/sessions/{sessions[0]['id']}").status_code == 204
    assert second.get("/api/me").status_code == 401
    assert first.get("/api/me").status_code == 200
    assert root.post(f"/api/users/{ivan_id}/sessions/close-all").json() == {"closed": 1}
    assert first.get("/api/me").status_code == 401
    assert root.post(f"/api/users/{ivan_id}/sessions/close-all").json() == {"closed": 0}
    assert root.get("/api/users/999/sessions").status_code == 404

    closed = [e for e in root.get("/api/audit").json() if e["action"] == "session_closed"]
    assert [e["details"] for e in closed] == ["ivan: усі (1)", "ivan: Firefox · Windows"]
    assert {e["action_label"] for e in closed} == {"Завершив сеанс"}
