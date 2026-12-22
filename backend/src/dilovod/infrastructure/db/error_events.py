"""The error journal and the admin marks in the database."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from sqlalchemy import Select, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from dilovod.domain.audit import AuditAction
from dilovod.domain.error_events import ErrorEvent, ErrorSummary
from dilovod.domain.live import ERROR_LOGGED
from dilovod.infrastructure.db.models import AuditRow, ErrorEventRow, MarkRow
from dilovod.infrastructure.db.notifications import send

FAILED_LOGINS = "failed_logins"  # mark name: failed logins looked at


class ErrorEvents:
    def __init__(self, session: Session) -> None:
        self.session = session

    def record(self, event: ErrorEvent) -> None:
        """A new error, or one more time of a known one (unseen again, newest details)."""
        values = {
            "kind": event.kind,
            "message": event.message[:2000],
            "detail": event.detail[-8000:],
            "path": event.path[:300],
            "login": event.login[:64],
            "request_id": event.request_id[:16],
        }
        statement = insert(ErrorEventRow).values(fingerprint=event.fingerprint, count=1, **values)
        statement = statement.on_conflict_do_update(
            index_elements=[ErrorEventRow.fingerprint],
            set_={
                **values,
                "count": ErrorEventRow.count + 1,
                "last_at": func.now(),
                "seen_at": None,
            },
        )
        self.session.execute(statement)
        send(self.session, json.dumps({"action": ERROR_LOGGED}))  # admins' badge (ADR-0032)

    def latest(self, limit: int = 500) -> list[ErrorSummary]:
        rows = self.session.scalars(
            select(ErrorEventRow).order_by(ErrorEventRow.last_at.desc()).limit(limit)
        )
        return [
            ErrorSummary(
                r.id,
                r.kind,
                r.message,
                r.detail,
                r.path,
                r.login,
                r.request_id,
                r.first_at,
                r.last_at,
                r.count,
                r.seen_at is not None,
            )
            for r in rows
        ]

    def unseen(self) -> int:
        return int(
            self.session.scalar(
                select(func.count())
                .select_from(ErrorEventRow)
                .where(ErrorEventRow.seen_at.is_(None))
            )
            or 0
        )

    def mark_seen(self) -> int:
        """Every error so far is looked at; returns how many were new."""
        result = self.session.execute(
            update(ErrorEventRow).where(ErrorEventRow.seen_at.is_(None)).values(seen_at=func.now())
        )
        return int(result.rowcount or 0)  # type: ignore[attr-defined]


class Marks:
    def __init__(self, session: Session) -> None:
        self.session = session

    def at(self, name: str) -> datetime | None:
        return self.session.scalar(select(MarkRow.at).where(MarkRow.name == name))

    def set_now(self, name: str) -> None:
        statement = insert(MarkRow).values(name=name, at=func.now())
        self.session.execute(
            statement.on_conflict_do_update(index_elements=[MarkRow.name], set_={"at": func.now()})
        )

    def failed_logins_unseen(self) -> int:
        """Failed and locked logins since an admin last pressed «Переглянуто»."""
        return int(self.session.scalar(self._unseen_failed(func.count())) or 0)

    def failed_logins_oldest_unseen(self) -> datetime | None:
        """When the oldest of them happened: the audit page opens the period down to it."""
        oldest: datetime | None = self.session.scalar(self._unseen_failed(func.min(AuditRow.at)))
        return oldest

    def _unseen_failed(self, what: Any) -> Select[Any]:
        since = self.at(FAILED_LOGINS)
        query = (
            select(what)
            .select_from(AuditRow)
            .where(AuditRow.action.in_([AuditAction.LOGIN_FAILED, AuditAction.LOGIN_LOCKED]))
        )
        if since is not None:
            query = query.where(AuditRow.at > since)
        return query
