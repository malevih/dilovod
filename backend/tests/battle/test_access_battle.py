"""Access to every route, discovered from the app itself: a new route cannot slip in open.
(/docs and /openapi.json of FastAPI are not reachable on the server: Caddy passes
only /api/* to the API.)

Without a session: 401 everywhere except the few public ones. A plain user: 403 on
admin routes (users, audit, developer export).
"""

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

PUBLIC = {"/api/health", "/api/login", "/api/logout", "/api/client-errors", "/api/version"}
ADMIN_ONLY = re.compile(r"^/api/(users|audit|feedback|errors|attention)")


def _routes(tmp_path: Path) -> list[tuple[str, str]]:
    """Every API route from the OpenAPI schema (sees included routers too)."""
    schema = create_app(settings_for(tmp_path / "storage")).openapi()
    return sorted(
        (method.upper(), path)
        for path, operations in schema["paths"].items()
        if path.startswith("/api/")
        for method in operations
    )


def _call(client: TestClient, method: str, path: str) -> int:
    url = re.sub(r"\{[^}]+\}", "1", path)  # any id: access is checked before the lookup
    return client.request(method, url, json={}).status_code


@pytest.fixture
def stranger(committing_sessions: sessionmaker[Session], tmp_path: Path) -> TestClient:
    return TestClient(create_app(settings_for(tmp_path / "storage")))


@pytest.fixture
def plain_user(committing_sessions: sessionmaker[Session], tmp_path: Path) -> TestClient:
    Auth(committing_sessions).create_user("user", PASSWORD, SYSTEM, Role.USER)
    client = TestClient(create_app(settings_for(tmp_path / "storage")))
    assert client.post("/api/login", json={"login": "user", "password": PASSWORD}).is_success
    return client


def test_every_route_needs_a_login(stranger: TestClient, tmp_path: Path) -> None:
    assert len(_routes(tmp_path)) > 20  # the app was really inspected
    open_routes = [
        (method, path)
        for method, path in _routes(tmp_path)
        if path not in PUBLIC and _call(stranger, method, path) != 401
    ]
    assert open_routes == []


def test_admin_routes_refuse_a_plain_user(plain_user: TestClient, tmp_path: Path) -> None:
    assert sum(bool(ADMIN_ONLY.match(p)) for _, p in _routes(tmp_path)) >= 5
    allowed = [
        (method, path)
        for method, path in _routes(tmp_path)
        if ADMIN_ONLY.match(path)
        and path != "/api/version"
        and _call(plain_user, method, path) != 403
    ]
    assert allowed == []
