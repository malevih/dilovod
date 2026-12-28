"""Documents in the database (docs/contracts/two-chiefs.md)."""

from __future__ import annotations

from sqlalchemy.orm import Session

from dilovod.domain.audit import Role
from dilovod.domain.documents import Document, Fields, Person
from dilovod.domain.users import short_name
from dilovod.infrastructure.db.models import DocumentRow, UserRow
from dilovod.infrastructure.db.session import NotFoundError


class Documents:
    def __init__(self, session: Session) -> None:
        self.session = session

    def get(self, document_id: int, *, lock: bool = False) -> Document:
        """``lock``: nobody else changes it until the transaction ends. The row is read again
        after the wait, so the rules decide on what the other person has just saved."""
        row = self.session.get(
            DocumentRow, document_id, with_for_update=lock or None, populate_existing=lock
        )
        if row is None:
            raise NotFoundError(f"document {document_id}")
        return Document(
            id=row.id,
            number=row.number,
            doc_date=row.doc_date,
            super_deadline=row.super_deadline,
            addressees=tuple(_person(a.user) for a in row.addressees),
            chiefs=tuple(
                _person(a.user) for a in row.addressees if a.as_chief and a.user.role is Role.CHIEF
            ),
            chief=_person(row.chief) if row.chief else None,
            executor=_person(row.executor) if row.executor else None,
            dept_deadline=row.dept_deadline,
            review=row.review,
            fields=Fields(row.classification_id, row.summary, row.copy_number, row.sheets),
            note=row.note,
            done_at=row.done_at,
        )

    def save(self, document: Document) -> None:
        """What the actions change; the registration fields and the розпис are not among it."""
        row = self.session.get_one(DocumentRow, document.id)
        row.chief_id = document.chief.id if document.chief else None
        row.executor_id = document.executor.id if document.executor else None
        row.dept_deadline = document.dept_deadline
        row.review = document.review
        row.classification_id = document.fields.classification_id
        row.summary = document.fields.summary
        row.copy_number = document.fields.copy_number
        row.sheets = document.fields.sheets
        row.note = document.note
        row.done_at = document.done_at

    def person(self, user_id: int) -> Person | None:
        user = self.session.get(UserRow, user_id)
        return _person(user) if user else None


def _person(user: UserRow) -> Person:
    name = short_name(user.last_name, user.first_name, user.login)
    return Person(user.id, name, user.role, user.blocked_at is not None)
