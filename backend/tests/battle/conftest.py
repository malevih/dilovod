"""Fixtures of the battle tests: a signed-in admin."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from dilovod.api.app import create_app
from dilovod.application.auth import Auth
from dilovod.domain.audit import SYSTEM, Role

from .battle_kit import PASSWORD, settings_for


@pytest.fixture
def client(committing_sessions: sessionmaker[Session], tmp_path: Path) -> Iterator[TestClient]:
    """Signed in as an admin, like Dmytro on the server."""
    Auth(committing_sessions).create_user("admin", PASSWORD, SYSTEM, Role.ADMIN)
    with TestClient(create_app(settings_for(tmp_path / "storage"))) as client:
        assert client.post("/api/login", json={"login": "admin", "password": PASSWORD}).is_success
        yield client
