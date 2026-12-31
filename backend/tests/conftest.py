"""A real PostgreSQL for repository and scenario tests.

Set TEST_DATABASE_URL (CI does; locally: the database from compose.yaml).
Without it these tests are skipped, so the rest of the suite runs anywhere.
"""

from __future__ import annotations

import os
from collections.abc import Iterator
from pathlib import Path
from typing import TYPE_CHECKING

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine, make_url, text
from sqlalchemy.orm import Session, sessionmaker

if TYPE_CHECKING:
    from office import Office  # tests/api/office.py

ALEMBIC_INI = Path(__file__).parents[1] / "alembic.ini"


def _own_database_per_worker() -> None:
    """``pytest -n 4`` (pytest-xdist): every worker gets its own *_test database, created on
    first use, because the tests truncate tables and listen for NOTIFY. Many tests read
    TEST_DATABASE_URL themselves, so the variable itself is rewritten for this process."""
    worker = os.environ.get("PYTEST_XDIST_WORKER")
    url = os.environ.get("TEST_DATABASE_URL")
    if not worker or not url:
        return
    base = make_url(url)
    name = base.database or ""
    if not name.endswith("_test"):
        return  # the engine fixture refuses it with a clear message
    own = f"{name[: -len('_test')]}_{worker}_test"
    admin = create_engine(base, isolation_level="AUTOCOMMIT")
    try:
        with admin.connect() as connection:
            exists = connection.scalar(
                text("SELECT 1 FROM pg_database WHERE datname = :n"), {"n": own}
            )
            if not exists:
                connection.execute(text(f'CREATE DATABASE "{own}"'))
    finally:
        admin.dispose()
    os.environ["TEST_DATABASE_URL"] = base.set(database=own).render_as_string(hide_password=False)


def _fast_password_hashing() -> None:
    """Real argon2, cheap settings: it is meant to be slow, and the suite logs in hundreds of
    times. Only this process; servers the battle tests start keep the real settings."""
    from pwdlib import PasswordHash
    from pwdlib.hashers.argon2 import Argon2Hasher

    from dilovod.application import auth

    auth._hasher = PasswordHash((Argon2Hasher(time_cost=1, memory_cost=1024, parallelism=1),))


_own_database_per_worker()
_fast_password_hashing()


def _alembic(connection: object) -> Config:
    config = Config(str(ALEMBIC_INI))
    config.attributes["connection"] = connection
    return config


@pytest.fixture(scope="session")
def engine() -> Iterator[Engine]:
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip("TEST_DATABASE_URL is not set")
    engine = create_engine(url)
    # The fixture drops every table first: never let it near a real database.
    if not (engine.url.database or "").endswith("_test"):
        pytest.fail(f"TEST_DATABASE_URL must point to a *_test database, not {engine.url.database}")
    with engine.begin() as connection:
        command.downgrade(_alembic(connection), "base")  # start from an empty schema
        command.upgrade(_alembic(connection), "head")
        connection.execute(text("DELETE FROM dictionary_items"))  # each test fills its own
    yield engine
    engine.dispose()


@pytest.fixture
def session(engine: Engine) -> Iterator[Session]:
    """Every test runs in a transaction that is rolled back: tests do not see each other."""
    with engine.connect() as connection:
        transaction = connection.begin()
        with Session(bind=connection, join_transaction_mode="create_savepoint") as session:
            yield session
        transaction.rollback()


@pytest.fixture
def committing_sessions(engine: Engine) -> Iterator[sessionmaker[Session]]:
    """Sessions that really commit (scenarios open their own transactions); tables emptied after."""
    yield sessionmaker(engine, expire_on_commit=False)
    with engine.begin() as connection:
        tables = (
            "audit_log, sessions, session_history, users, error_events, admin_marks, proposals, "
            "dictionary_items, documents, document_addressees, notifications, "
            "cases, filings"
        )
        connection.execute(text(f"TRUNCATE {tables} CASCADE"))


# --- the office of docs/contracts/prepared-and-cases.md: real people signed in, the довідники
# filled (tests/api/office.py); here, not in tests/api/conftest.py: one conftest name for mypy


@pytest.fixture(autouse=True)
def _early_day(monkeypatch: pytest.MonkeyPatch) -> None:
    """The scenarios have fixed dates (27.01.2027) and register overdue documents: for the
    «not past» rule it is always autumn 2026, so they do not start failing one day."""
    from datetime import date

    from dilovod.infrastructure.db.documents import Documents

    monkeypatch.setattr(Documents, "today", lambda _: date(2026, 10, 1))


@pytest.fixture
def office(committing_sessions: sessionmaker[Session]) -> Iterator[Office]:
    # imported here: tests/api is on the path only for the tests there, and the app only after
    # the fast password hashing above is in place
    from fastapi.testclient import TestClient
    from office import PASSWORD, PEOPLE, Office

    from dilovod.api.app import create_app
    from dilovod.api.settings import Settings
    from dilovod.application.auth import Auth
    from dilovod.domain.audit import SYSTEM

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
