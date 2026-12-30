"""The users page: every account with its last login, block and unblock."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from dilovod.domain.audit import AuditAction, Role
from dilovod.domain.users import short_name
from dilovod.infrastructure.db.models import AuditRow, UserRow
from dilovod.infrastructure.db.session import NotFoundError


@dataclass(frozen=True, slots=True)
class UserRecord:
    id: int
    login: str
    role: Role
    created_at: datetime
    blocked_at: datetime | None
    last_login: datetime | None
    last_name: str = ""
    first_name: str = ""
    rank: str | None = None  # 1.8
    chief_id: int | None = None  # his начальник (prepared-and-cases, rule 1)
    reconcile_all: bool = False  # «Звірка» of everything (stages4-7.md, rule 13)
    reconcile_chief_id: int | None = None  # «Звірка» of this начальник's відділ

    @property
    def name(self) -> str:
        return short_name(self.last_name, self.first_name, self.login)


class UserDirectory:
    def __init__(self, session: Session) -> None:
        self.session = session

    def all(self) -> list[UserRecord]:
        last = (
            select(AuditRow.user_id, func.max(AuditRow.at).label("at"))
            .where(AuditRow.action == AuditAction.LOGIN_OK)
            .group_by(AuditRow.user_id)
            .subquery()
        )
        rows = self.session.execute(
            select(UserRow, last.c.at)
            .outerjoin(last, last.c.user_id == UserRow.id)
            .order_by(UserRow.login)
        )
        return [_record(user, at) for user, at in rows]

    def get(self, user_id: int) -> UserRecord:
        row = self.session.get(UserRow, user_id)
        if row is None:
            raise NotFoundError(f"user {user_id}")
        return _record(row, None)

    def active_admins(self) -> int:
        """Counted with the rows locked, so two admins cannot block each other at once."""
        ids = self.session.scalars(
            select(UserRow.id)
            .where(UserRow.role == Role.ADMIN, UserRow.blocked_at.is_(None))
            .with_for_update()
        )
        return len(list(ids))

    def update(
        self, user_id: int, last_name: str, first_name: str, role: Role, rank: str | None
    ) -> None:
        row = self.session.get(UserRow, user_id)
        if row is None:
            raise NotFoundError(f"user {user_id}")
        row.last_name, row.first_name, row.role, row.rank = last_name, first_name, role, rank

    def set_chief(self, user_id: int, chief_id: int | None) -> None:
        row = self.session.get(UserRow, user_id)
        if row is None:
            raise NotFoundError(f"user {user_id}")
        row.chief_id = chief_id

    def set_reconcile(self, user_id: int, everything: bool, chief_id: int | None) -> None:
        row = self.session.get(UserRow, user_id)
        if row is None:
            raise NotFoundError(f"user {user_id}")
        row.reconcile_all, row.reconcile_chief_id = everything, chief_id

    def set_blocked(self, user_id: int, at: datetime | None) -> None:
        row = self.session.get(UserRow, user_id)
        if row is None:
            raise NotFoundError(f"user {user_id}")
        row.blocked_at = at


def _record(row: UserRow, last_login: datetime | None) -> UserRecord:
    return UserRecord(
        row.id,
        row.login,
        row.role,
        row.created_at,
        row.blocked_at,
        last_login,
        row.last_name,
        row.first_name,
        row.rank,
        row.chief_id,
        row.reconcile_all,
        row.reconcile_chief_id,
    )
