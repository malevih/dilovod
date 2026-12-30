"""«Звірка» in the database (docs/contracts/stages4-7.md, rules 13–16)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from dilovod.domain.users import short_name
from dilovod.infrastructure.db.models import ReconcileMarkRow, UserRow
from dilovod.infrastructure.db.session import NotFoundError


@dataclass(frozen=True, slots=True)
class Mark:
    found: bool
    comment: str
    by: str  # «Коваль Д.»
    at: datetime


class Marks:
    def __init__(self, session: Session) -> None:
        self.session = session

    def right(self, user_id: int) -> tuple[bool, int | None]:
        """(everything, the начальник whose відділ); (False, None): no «Звірка»."""
        row = self.session.get(UserRow, user_id)
        if row is None:
            raise NotFoundError(f"user {user_id}")
        return row.reconcile_all, row.reconcile_chief_id

    def of(self, document_ids: list[int]) -> dict[int, Mark]:
        rows = self.session.scalars(
            select(ReconcileMarkRow)
            .where(ReconcileMarkRow.document_id.in_(document_ids))
            .options(selectinload(ReconcileMarkRow.by))
            .execution_options(populate_existing=True)  # ``put`` wrote past the ORM
        )
        return {row.document_id: _mark(row) for row in rows}

    def put(self, document_id: int, found: bool, comment: str, by_id: int) -> Mark:
        """The new mark replaces the last one; the earlier ones stay in the audit log."""
        values = {"found": found, "comment": comment, "by_id": by_id}
        self.session.execute(
            insert(ReconcileMarkRow)
            .values(document_id=document_id, **values)
            .on_conflict_do_update(
                index_elements=[ReconcileMarkRow.document_id],
                set_={**values, "at": func.now()},
            )
        )
        return self.of([document_id])[document_id]


def _mark(row: ReconcileMarkRow) -> Mark:
    by = row.by
    return Mark(row.found, row.comment, short_name(by.last_name, by.first_name, by.login), row.at)
