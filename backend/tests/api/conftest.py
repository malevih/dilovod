"""The office fixture: real people signed in, the довідники filled (tests/api/office.py)."""

from __future__ import annotations

import os
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from office import PASSWORD, PEOPLE, Office
from sqlalchemy.orm import Session, sessionmaker

from dilovod.api.app import create_app
from dilovod.api.settings import Settings
from dilovod.application.auth import Auth
from dilovod.domain.audit import SYSTEM


@pytest.fixture
def office(committing_sessions: sessionmaker[Session]) -> Iterator[Office]:
    auth = Auth(committing_sessions)
    settings = Settings(database_url=os.environ["TEST_DATABASE_URL"], secure_cookies=False)
    app = create_app(settings)
    clients, ids = {}, {}
    for login, (role, last_name) in PEOPLE.items():
        auth.create_user(login, PASSWORD, SYSTEM, role, last_name, "А")
        client = TestClient(app)
        signed_in = client.post("/api/login", json={"login": login, "password": PASSWORD})
        clients[login], ids[login] = client, signed_in.json()["id"]
    items = {}
    for kind, name in (
        ("resolution", "До виконання"),
        ("result", "Створено документ"),
        ("result", "Відпрацьовано"),
        ("classification", "ДСК"),
    ):
        made = clients["honchar"].post("/api/dictionaries", json={"kind": kind, "name": name})
        items[name] = made.json()["id"]
    yield Office(clients, ids, items)
