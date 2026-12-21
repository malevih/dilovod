"""A committed change sends a NOTIFY; a rolled-back one does not (PostgreSQL delivers NOTIFY
only after COMMIT); quiet actions send nothing."""

from __future__ import annotations

import json
import os
from collections.abc import Iterator

import psycopg
import pytest
from sqlalchemy.orm import Session, sessionmaker

from dilovod.domain.audit import Actor, AuditAction
from dilovod.domain.live import CHANNEL
from dilovod.infrastructure.db.accounts import Accounts
from dilovod.infrastructure.db.session import transaction
from dilovod.infrastructure.live import libpq_url


@pytest.fixture
def listener(committing_sessions: sessionmaker[Session]) -> Iterator[psycopg.Connection]:
    with psycopg.connect(libpq_url(os.environ["TEST_DATABASE_URL"]), autocommit=True) as conn:
        conn.execute(f"LISTEN {CHANNEL}")
        yield conn


def _received(conn: psycopg.Connection) -> list[dict]:  # type: ignore[type-arg]
    return [json.loads(n.payload) for n in conn.notifies(timeout=0.5)]


ADMIN = Actor("admin", None, is_admin=True)


def test_a_committed_change_notifies(
    committing_sessions: sessionmaker[Session], listener: psycopg.Connection
) -> None:
    with transaction(committing_sessions) as session:
        Accounts(session).record(ADMIN.event(AuditAction.USER_CREATED, "user:5", "anna"))
    assert _received(listener) == [{"action": "user_created", "object": "user:5", "actor_id": None}]


def test_a_rolled_back_change_tells_nobody(
    committing_sessions: sessionmaker[Session], listener: psycopg.Connection
) -> None:
    with pytest.raises(RuntimeError), transaction(committing_sessions) as session:
        Accounts(session).record(ADMIN.event(AuditAction.USER_CREATED, "user:5"))
        raise RuntimeError("the change fails")
    assert _received(listener) == []


def test_quiet_actions_send_nothing(
    committing_sessions: sessionmaker[Session], listener: psycopg.Connection
) -> None:
    with transaction(committing_sessions) as session:
        Accounts(session).record(ADMIN.event(AuditAction.LOGIN_OK))
    assert _received(listener) == []
