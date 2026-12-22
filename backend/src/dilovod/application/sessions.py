"""«Активні сеанси» (1.6.2, ADR-0034): where a person is signed in, and «Завершити».

Everyone sees and ends his own sessions; an admin — anybody's. Every «Завершити» goes to
the audit log; the closed browser is sent to the sign-in page by the live stream.
"""

from __future__ import annotations

from sqlalchemy.orm import Session, sessionmaker

from dilovod.domain.audit import Actor, AuditAction
from dilovod.domain.errors import ForbiddenError
from dilovod.infrastructure.db.accounts import Accounts, LoginSession
from dilovod.infrastructure.db.session import NotFoundError, transaction
from dilovod.infrastructure.db.users import UserDirectory


class Sessions:
    def __init__(self, sessions: sessionmaker[Session]) -> None:
        self.sessions = sessions

    def of(self, user_id: int, actor: Actor, token: str | None) -> list[LoginSession]:
        _may(actor, user_id)
        with transaction(self.sessions) as session:
            UserDirectory(session).get(user_id)  # NotFoundError for a wrong id
            return Accounts(session).sessions_of(user_id, token)

    def close(self, user_id: int, session_id: int, actor: Actor) -> None:
        _may(actor, user_id)
        with transaction(self.sessions) as session:
            accounts = Accounts(session)
            found = next((s for s in accounts.sessions_of(user_id) if s.id == session_id), None)
            if found is None or not accounts.close_session_of(user_id, session_id):
                raise NotFoundError(f"session {session_id}")
            owner = UserDirectory(session).get(user_id)
            accounts.record(
                actor.event(
                    AuditAction.SESSION_CLOSED, f"user:{user_id}", f"{owner.login}: {found.device}"
                )
            )

    def close_others(self, actor: Actor, token: str) -> int:
        """«Завершити всі інші»: this browser stays signed in."""
        assert actor.user_id is not None  # noqa: S101 (a signed-in person)
        with transaction(self.sessions) as session:
            accounts = Accounts(session)
            closed = accounts.close_other_sessions(actor.user_id, token)
            if closed:
                accounts.record(
                    actor.event(
                        AuditAction.SESSION_CLOSED,
                        f"user:{actor.user_id}",
                        f"{actor.login}: усі інші ({closed})",
                    )
                )
            return closed

    def close_all(self, user_id: int, actor: Actor) -> int:
        """The admin's «Завершити всі» for one person."""
        _may(actor, user_id)
        with transaction(self.sessions) as session:
            owner = UserDirectory(session).get(user_id)
            accounts = Accounts(session)
            closed = accounts.close_sessions_of(user_id)
            if closed:
                accounts.record(
                    actor.event(
                        AuditAction.SESSION_CLOSED,
                        f"user:{user_id}",
                        f"{owner.login}: усі ({closed})",
                    )
                )
            return closed


def _may(actor: Actor, user_id: int) -> None:
    if actor.user_id != user_id and not actor.is_admin:
        raise ForbiddenError("Чужі сеанси бачить лише адміністратор.")
