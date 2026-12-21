"""Every request is logged with its id; an unexpected error gives the person a code."""

from __future__ import annotations

import json
import logging
import os
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

import dilovod
from dilovod.api.app import create_app
from dilovod.api.settings import Settings
from dilovod.application.auth import Auth
from dilovod.domain.audit import SYSTEM

PASSWORD = "correct horse battery"  # noqa: S105 (test user)


@pytest.fixture
def app_and_logs(
    committing_sessions: sessionmaker[Session], tmp_path: Path
) -> Iterator[tuple[TestClient, Path]]:
    settings = Settings(
        database_url=os.environ["TEST_DATABASE_URL"],
        secure_cookies=False,
        log_dir=tmp_path / "logs",
    )
    Auth(committing_sessions).create_user("olena", PASSWORD, SYSTEM)
    app = create_app(settings)

    @app.get("/api/boom")
    def boom() -> None:
        raise RuntimeError("something nobody expected")

    with TestClient(app, raise_server_exceptions=False) as client:
        yield client, tmp_path / "logs" / "dilovod.log"
    logging.getLogger().handlers.clear()


def _lines(path: Path) -> list[dict[str, object]]:
    for handler in logging.getLogger().handlers:
        handler.flush()
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def test_requests_and_who(app_and_logs: tuple[TestClient, Path]) -> None:
    client, path = app_and_logs
    client.post("/api/login", json={"login": "olena", "password": PASSWORD})
    response = client.get("/api/me")
    lines = _lines(path)
    assert str(lines[0]["msg"]).startswith("dilovod ")  # started: the version
    line = next(entry for entry in lines if entry["msg"] == "GET /api/me 200")
    assert line["user"] == "olena" and line["request"] == response.headers["x-request-id"]
    assert PASSWORD not in path.read_text(encoding="utf-8")


def test_an_unexpected_error_has_a_code(app_and_logs: tuple[TestClient, Path]) -> None:
    client, path = app_and_logs
    response = client.get("/api/boom")
    assert response.status_code == 500
    code = response.headers["x-request-id"]
    assert code in response.json()["detail"]
    [crash] = [e for e in _lines(path) if e["msg"] == "unhandled error"]
    assert crash["request"] == code and "something nobody expected" in str(crash["error"])


def test_browser_errors_reach_the_log(app_and_logs: tuple[TestClient, Path]) -> None:
    client, path = app_and_logs
    assert (
        client.post(
            "/api/client-errors", json={"message": "x is undefined", "page": "/vkhidni/3"}
        ).status_code
        == 204
    )
    [line] = [e for e in _lines(path) if e["where"] == "dilovod.browser"]
    assert line["msg"] == "x is undefined" and line["page"] == "/vkhidni/3"


def test_version_needs_no_login(app_and_logs: tuple[TestClient, Path]) -> None:
    client, _ = app_and_logs
    assert client.get("/api/version").json() == {"version": dilovod.__version__}
