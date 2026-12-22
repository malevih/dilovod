"""«Користувачі» through the API: admin only; block, unblock, new password."""

from __future__ import annotations

import os
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from dilovod.api.app import create_app
from dilovod.api.settings import Settings
from dilovod.application.auth import Auth
from dilovod.domain.audit import SYSTEM, Role
from dilovod.domain.errors import InputError

FIXTURES = Path(__file__).parents[1] / "fixtures"
PASSWORD = "correct horse battery"  # noqa: S105 (test users)


@pytest.fixture
def client(committing_sessions: sessionmaker[Session], tmp_path: Path) -> Iterator[TestClient]:
    settings = Settings(
        database_url=os.environ["TEST_DATABASE_URL"],
        secure_cookies=False,
    )
    Auth(committing_sessions).create_user("boss", PASSWORD, SYSTEM, Role.ADMIN)
    with TestClient(create_app(settings)) as client:
        yield client


def _login(client: TestClient, login: str, password: str = PASSWORD) -> TestClient:
    response = client.post("/api/login", json={"login": login, "password": password})
    assert response.status_code == 200, response.text
    return client


NAMES = {"last_name": "Коваленко", "first_name": "Олена", "rank": "капітан"}


def _new(login: str, **extra: str) -> dict[str, str]:
    """What the «Новий користувач» form sends."""
    return {"login": login, "password": PASSWORD, **NAMES, **extra}


def _second(client: TestClient) -> TestClient:
    """A separate browser: its own cookie jar."""
    return TestClient(client.app)


def test_only_admins(client: TestClient) -> None:
    _login(client, "boss")
    client.post("/api/users", json=_new("olena"))
    olena = _login(_second(client), "olena")
    assert olena.get("/api/users").status_code == 403
    assert olena.post("/api/users", json=_new("x1x")).status_code == 403


def test_create_list_and_refuse_a_taken_login(client: TestClient) -> None:
    _login(client, "boss")
    made = client.post("/api/users", json=_new(" Olena.K ", role="chief"))
    assert made.status_code == 201
    body = made.json()
    assert (body["login"], body["role_label"], body["name"]) == (
        "olena.k",
        "начальник",
        "Коваленко О.",
    )
    again = client.post("/api/users", json=_new("OLENA.K"))
    assert again.status_code == 400 and "зайнятий" in again.json()["detail"]
    assert client.post("/api/users", json=_new("ок")).status_code == 400
    short = {**_new("ivan"), "password": "short"}
    assert client.post("/api/users", json=short).status_code == 400
    listed = {u["login"]: u for u in client.get("/api/users").json()}
    assert listed["boss"]["last_login"] is not None and listed["olena.k"]["last_login"] is None
    assert listed["boss"]["name"] == "boss"  # made on the server without a name


def test_the_web_makes_any_role_but_admin(client: TestClient) -> None:
    """05.11: an admin is made on the server only (wizard, control panel)."""
    _login(client, "boss")
    assert client.post("/api/users", json=_new("deputy", role="admin")).status_code == 422
    nameless = {"login": "ivan", "password": PASSWORD, "last_name": "  ", "first_name": "І"}
    refused = client.post("/api/users", json=nameless)
    assert refused.status_code == 400 and "прізвище" in refused.json()["detail"]


def test_change_name_and_role_is_in_the_audit_log(client: TestClient) -> None:
    _login(client, "boss")
    ivan = client.post("/api/users", json=_new("ivan")).json()
    changed = client.patch(
        f"/api/users/{ivan['id']}",
        json={"last_name": "Шевчук", "first_name": "Іван", "role": "chief", "rank": "майор"},
    )
    assert changed.status_code == 200
    assert (changed.json()["name"], changed.json()["role"]) == ("Шевчук І.", "chief")
    to_admin = client.patch(
        f"/api/users/{ivan['id']}",
        json={"last_name": "Шевчук", "first_name": "Іван", "role": "admin", "rank": "майор"},
    )
    assert to_admin.status_code == 400
    me = next(u for u in client.get("/api/users").json() if u["login"] == "boss")
    demote = client.patch(f"/api/users/{me['id']}", json={**NAMES, "role": "user"})
    assert demote.status_code == 400 and "панелі" in demote.json()["detail"]
    entry = next(e for e in client.get("/api/audit").json() if e["action"] == "user_changed")
    assert "Шевчук І." in entry["details"] and "начальник" in entry["details"]


def test_block_logs_out_and_unblock_lets_in(client: TestClient) -> None:
    _login(client, "boss")
    ivan_id = client.post("/api/users", json=_new("ivan")).json()["id"]
    ivan = _login(_second(client), "ivan")

    assert client.post(f"/api/users/{ivan_id}/block").status_code == 204
    assert ivan.get("/api/me").status_code == 401  # thrown out at once
    refused = ivan.post("/api/login", json={"login": "ivan", "password": PASSWORD})
    assert refused.status_code == 401 and "заблоковано" in refused.json()["detail"]
    wrong = ivan.post("/api/login", json={"login": "ivan", "password": "wrong password"})
    assert "заблоковано" not in wrong.json()["detail"]  # no hint without the password
    taken = client.post("/api/users", json=_new("ivan"))
    assert "розблокувати" in taken.json()["detail"]

    assert client.post(f"/api/users/{ivan_id}/unblock").status_code == 204
    _login(ivan, "ivan")
    labels = [e["action_label"] for e in client.get("/api/audit").json()]
    assert "Заблоковано користувача" in labels and "Розблоковано користувача" in labels


def test_admins_cannot_lock_everyone_out(
    client: TestClient, committing_sessions: sessionmaker[Session]
) -> None:
    _login(client, "boss")
    me = next(u for u in client.get("/api/users").json() if u["login"] == "boss")
    self_block = client.post(f"/api/users/{me['id']}/block")
    assert self_block.status_code == 400 and "самого себе" in self_block.json()["detail"]

    other = Auth(committing_sessions).create_user("deputy", PASSWORD, SYSTEM, Role.ADMIN)
    deputy = _login(_second(client), "deputy")
    assert deputy.post(f"/api/users/{me['id']}/block").status_code == 204  # two admins: fine
    last = deputy.post(f"/api/users/{other.id}/block")
    assert last.status_code == 400  # deputy is himself the last one


def test_new_password_logs_out_and_the_old_one_stops(client: TestClient) -> None:
    _login(client, "boss")
    ivan_id = client.post("/api/users", json=_new("ivan")).json()["id"]
    ivan = _login(_second(client), "ivan")
    new = "another long password"
    assert client.post(f"/api/users/{ivan_id}/password", json={"password": new}).status_code == 204
    assert ivan.get("/api/me").status_code == 401
    assert ivan.post("/api/login", json={"login": "ivan", "password": PASSWORD}).status_code == 401
    _login(ivan, "ivan", new)
    details = " ".join(e["details"] for e in client.get("/api/audit").json())
    assert new not in details
    assert client.post("/api/users/9999/password", json={"password": new}).status_code == 404


def test_reset_password_from_the_server(
    client: TestClient, committing_sessions: sessionmaker[Session]
) -> None:
    from dilovod.application.users import Users

    _login(client, "boss")
    ivan_id = client.post("/api/users", json=_new("ivan")).json()["id"]
    client.post(f"/api/users/{ivan_id}/block")
    users = Users(committing_sessions, Auth(committing_sessions))
    user = users.reset_password(" IVAN ", "brand new password", SYSTEM)
    assert user.blocked_at is None  # the emergency button also unblocks
    _login(_second(client), "ivan", "brand new password")
    with pytest.raises(InputError):
        users.reset_password("nobody", "brand new password", SYSTEM)


def test_lock_warns_first_and_a_reset_lifts_it(
    client: TestClient, committing_sessions: sessionmaker[Session]
) -> None:
    from dilovod.application.auth import LOCK_AFTER
    from dilovod.application.users import Users

    _login(client, "boss")
    client.post("/api/users", json=_new("ivan"))
    ivan = _second(client)
    messages = [
        ivan.post("/api/login", json={"login": "ivan", "password": "wrong one!"}).json()["detail"]
        for _ in range(LOCK_AFTER)
    ]
    assert "Залишилось спроб: 2" in messages[-3] and "Залишилось спроб: 1" in messages[-2]
    locked = ivan.post("/api/login", json={"login": "ivan", "password": PASSWORD})
    assert locked.status_code == 429 and "Забагато спроб" in locked.json()["detail"]

    Users(committing_sessions, Auth(committing_sessions)).reset_password(
        "ivan", "a brand new password", SYSTEM
    )
    _login(ivan, "ivan", "a brand new password")  # no 15-minute wait after a reset


def test_every_audit_action_has_a_label() -> None:
    """A new action without a Ukrainian label would show its code on the audit page."""
    from dilovod.api.schemas import ACTION_LABELS
    from dilovod.domain.audit import AuditAction

    assert set(ACTION_LABELS) == set(AuditAction)


def test_audit_and_errors_show_names_not_logins(client: TestClient) -> None:
    """1.6.0: «Коваленко О.» in the audit log and the error journal; the admin made by the
    wizard has no name, so the login stays; a login with no account (a typo) too."""
    _login(client, "boss")
    assert client.post("/api/users", json=_new("olena")).status_code == 201
    olena = _login(_second(client), "olena")
    olena.post("/api/client-errors", json={"message": "boom", "stack": "", "page": "/"})
    _second(client).post("/api/login", json={"login": "nobody", "password": "wrong password!"})

    names = {e["login"]: e["name"] for e in client.get("/api/audit").json()}
    assert names["olena"] == "Коваленко О."
    assert names["boss"] == "boss"
    assert names["nobody"] == "nobody"
    [error] = [e for e in client.get("/api/errors").json() if e["message"] == "boom"]
    assert (error["login"], error["name"]) == ("olena", "Коваленко О.")
