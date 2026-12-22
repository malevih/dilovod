"""Live updates in the database (ADR-0032 of ProCheck).

``publish`` runs inside the transaction of the change; ``pg_notify`` is delivered by PostgreSQL
only after COMMIT — a rolled-back change tells nobody anything. The bell (notifications per
person) comes with the documents (PLAN.md, stage 6).
"""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from dilovod.domain import live
from dilovod.domain.audit import AuditEvent


def publish(session: Session, event: AuditEvent) -> None:
    """The hint for the open screens."""
    if live.is_live(event.action):
        send(session, live.payload(event))


def send(session: Session, payload: str) -> None:
    session.execute(select(func.pg_notify(live.CHANNEL, payload)))
