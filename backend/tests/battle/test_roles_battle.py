"""Roles: адміністратор, суперначальник, начальник, співробітник — through the real API.
Nobody but the admin reaches the admin sections; the admin role is given on the server only."""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from dilovod.api.app import create_app
from dilovod.application.auth import Auth
from dilovod.domain.audit import SYSTEM, Role

from .battle_kit import PASSWORD, settings_for
from .test_access_battle import ADMIN_ONLY, _call, _routes


def _login(tmp_path: Path, login: str) -> TestClient:
    client = TestClient(create_app(settings_for(tmp_path / "storage")))
    assert client.post("/api/login", json={"login": login, "password": PASSWORD}).is_success
    return client


@pytest.fixture
def team(committing_sessions: sessionmaker[Session], tmp_path: Path) -> dict[str, TestClient]:
    auth = Auth(committing_sessions)
    auth.create_user("boss", PASSWORD, SYSTEM, Role.CHIEF, "Коваленко", "Олена")
    auth.create_user("anna", PASSWORD, SYSTEM, Role.USER, "Шевченко", "Анна")
    auth.create_user("ivan", PASSWORD, SYSTEM, Role.USER, "Бондар", "Іван")
    return {login: _login(tmp_path, login) for login in ("boss", "anna", "ivan")}


def test_chief_is_refused_the_admin_sections(team: dict[str, TestClient], tmp_path: Path) -> None:
    allowed = [
        (method, path)
        for method, path in _routes(tmp_path)
        if ADMIN_ONLY.match(path) and _call(team["boss"], method, path) != 403
    ]
    assert allowed == []


def test_me_shows_name_and_role(team: dict[str, TestClient]) -> None:
    me = team["boss"].get("/api/me").json()
    assert (me["name"], me["role"], me["role_label"]) == ("Коваленко О.", "chief", "начальник")


def test_chief_cannot_be_made_admin_over_the_web(
    committing_sessions: sessionmaker[Session], tmp_path: Path
) -> None:
    Auth(committing_sessions).create_user("root", PASSWORD, SYSTEM, Role.ADMIN, "Адмін", "Головний")
    admin = _login(tmp_path, "root")
    made = admin.post(
        "/api/users",
        json={
            "login": "olga",
            "password": PASSWORD,
            "role": "superchief",
            "last_name": "Мельник",
            "first_name": "Ольга",
            "rank": "лейтенант",
        },
    )
    assert made.status_code == 201, made.text
    olga = made.json()["id"]
    raised = admin.patch(
        f"/api/users/{olga}", json={"last_name": "Мельник", "first_name": "Ольга", "role": "admin"}
    )
    assert raised.status_code == 400 and "на сервері" in raised.json()["detail"]
    assert re.search("суперначальник", _login(tmp_path, "olga").get("/api/me").json()["role_label"])
