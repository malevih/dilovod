"""Record the program's errors where an admin sees them; tell what needs attention.

Recording never raises: a broken journal must not turn an error into a worse one.
It is logged instead, so nothing vanishes.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy.orm import Session, sessionmaker

from dilovod.domain.audit import Actor, AuditAction
from dilovod.domain.error_events import ErrorEvent, ErrorSummary
from dilovod.infrastructure.db.accounts import Accounts
from dilovod.infrastructure.db.error_events import FAILED_LOGINS, ErrorEvents, Marks
from dilovod.infrastructure.db.session import transaction

log = logging.getLogger("dilovod.errors")


@dataclass(frozen=True, slots=True)
class Attention:
    """What an admin has not looked at yet (badges in the menu)."""

    errors: int
    failed_logins: int
    failed_logins_since: datetime | None = None  # the oldest unseen one


class ErrorJournal:
    def __init__(self, sessions: sessionmaker[Session] | None) -> None:
        self.sessions = sessions

    def record(self, event: ErrorEvent) -> None:
        if self.sessions is None:  # recognition without a database (command line, tests)
            return
        try:
            with transaction(self.sessions) as session:
                ErrorEvents(session).record(event)
        except Exception:
            log.exception(f"could not record an error in the journal: {event.message}")

    def latest(self) -> list[ErrorSummary]:
        with transaction(self._sessions()) as session:
            return ErrorEvents(session).latest()

    def attention(self) -> Attention:
        with transaction(self._sessions()) as session:
            marks = Marks(session)
            return Attention(
                ErrorEvents(session).unseen(),
                marks.failed_logins_unseen(),
                marks.failed_logins_oldest_unseen(),
            )

    def errors_seen(self, actor: Actor) -> None:
        with transaction(self._sessions()) as session:
            count = ErrorEvents(session).mark_seen()
            Accounts(session).record(
                actor.event(AuditAction.ERRORS_SEEN, details=f"нових помилок: {count}")
            )

    def failed_logins_seen(self, actor: Actor) -> None:
        with transaction(self._sessions()) as session:
            marks = Marks(session)
            count = marks.failed_logins_unseen()
            marks.set_now(FAILED_LOGINS)
            Accounts(session).record(
                actor.event(AuditAction.FAILED_LOGINS_SEEN, details=f"невдалих входів: {count}")
            )

    def _sessions(self) -> sessionmaker[Session]:
        if self.sessions is None:
            raise RuntimeError("the error journal needs the database")
        return self.sessions
