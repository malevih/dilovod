"""The audit log page (admins only): the newest entries, with people's names."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from dilovod.domain.users import short_name
from dilovod.infrastructure.db.accounts import Accounts, AuditEntry
from dilovod.infrastructure.db.models import UserRow
from dilovod.infrastructure.db.session import transaction

AUDIT_LIMIT = 5000  # rows the audit page gets at once


class AuditLog:
    def __init__(self, sessions: sessionmaker[Session]) -> None:
        self.sessions = sessions

    def entries(self, days: int, limit: int = AUDIT_LIMIT) -> list[AuditEntry]:
        since = datetime.now(UTC) - timedelta(days=days)
        with transaction(self.sessions) as session:
            return list(Accounts(session).audit_log(since, newest_first=True, limit=limit))

    def person_names(self, logins: set[str]) -> dict[str, str]:
        """login → «Коваленко О.». A login with no account or no name stays as is."""
        logins = {login for login in logins if login}
        if not logins:
            return {}
        with transaction(self.sessions) as session:
            rows = session.execute(
                select(UserRow.login, UserRow.last_name, UserRow.first_name).where(
                    UserRow.login.in_(logins)
                )
            )
            return {login: short_name(last, first, login) for login, last, first in rows}
