"""Documents in the database (docs/contracts/two-chiefs.md, prepared-and-cases.md)."""

from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import Select, delete, exists, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from dilovod.domain.audit import Actor, Role
from dilovod.domain.documents import DocKind, Document, Fields, Person, Review
from dilovod.domain.errors import InputError
from dilovod.domain.users import short_name
from dilovod.infrastructure.db.models import DocumentAddresseeRow, DocumentRow, UserRow
from dilovod.infrastructure.db.session import NotFoundError

LIST_LIMIT = 500  # shortcut: no paging yet; a year of documents fits, add paging past that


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
        return _document(row)

    def add(self, document: Document) -> Document:
        """A new row with its розпис; the id comes back in the returned document."""
        row = DocumentRow(
            kind=document.kind,
            number=document.number,
            doc_date=document.doc_date,
            super_deadline=document.super_deadline,
            resolution_id=document.resolution_id,
            urgent=document.urgent,
            addressees=[
                DocumentAddresseeRow(user_id=p.id, as_chief=p.role is Role.CHIEF)
                for p in document.addressees
            ],
        )
        self.session.add(row)
        self._write(row, document)
        try:
            with self.session.begin_nested():
                self.session.flush()
        except IntegrityError as error:
            if "uq_documents_prepared_number" in str(error.orig):
                raise InputError(f"Підготовлений {document.number} уже є.") from error
            raise
        return _document(row)

    def save(self, document: Document) -> None:
        """What the actions change; the registration fields and the розпис are not among it."""
        row = self.session.get_one(DocumentRow, document.id)
        row.doc_date = document.doc_date  # a prepared one's author may correct it
        self._write(row, document)

    def visible(self, actor: Actor, *, mine: bool = False, query: str = "") -> list[Document]:
        """The same people as ``rules.sees``, in SQL. Open urgent ones first, then newest."""
        stmt = _scope(_documents(), actor, mine=mine)
        if words := query.strip():
            like = f"%{_escape(words)}%"
            stmt = stmt.where(or_(DocumentRow.number.ilike(like), DocumentRow.summary.ilike(like)))
        open_urgent = DocumentRow.urgent & (DocumentRow.review != Review.APPROVED)
        stmt = stmt.order_by(
            open_urgent.desc(), DocumentRow.doc_date.desc(), DocumentRow.id.desc()
        ).limit(LIST_LIMIT)
        return [_document(row) for row in self.session.scalars(stmt)]

    def due(self, actor: Actor, start: date, end: date) -> list[Document]:
        """«Календар» (stages4-7.md, rules 5–6): incoming ones not closed, due in [start, end]."""
        due = func.coalesce(DocumentRow.dept_deadline, DocumentRow.super_deadline)
        stmt = _scope(_documents(), actor).where(
            DocumentRow.kind == DocKind.INCOMING,
            DocumentRow.review != Review.APPROVED,
            due.between(start, end),
        )
        return [_document(row) for row in self.session.scalars(stmt.order_by(due, DocumentRow.id))]

    def dated(self, actor: Actor, start: date, end: date) -> list[Document]:
        """Everything he sees dated in [start, end], without a limit: «Статистика» counts it all."""
        stmt = _scope(_documents(), actor).where(DocumentRow.doc_date.between(start, end))
        return [_document(row) for row in self.session.scalars(stmt.order_by(DocumentRow.doc_date))]

    def department(self, chief_id: int | None) -> list[Document]:
        """«Звірка»: the відділ of the начальник — what he leads and what his people do; None: all.
        Oldest first: the order of the журнал."""
        stmt = _documents()
        if chief_id is not None:
            people = select(UserRow.id).where(UserRow.chief_id == chief_id)
            led = exists().where(
                DocumentAddresseeRow.document_id == DocumentRow.id,
                DocumentAddresseeRow.user_id == chief_id,
                DocumentAddresseeRow.as_chief,
            )
            stmt = stmt.where(
                or_(
                    led,
                    DocumentRow.chief_id == chief_id,
                    DocumentRow.executor_id == chief_id,
                    DocumentRow.executor_id.in_(people),
                )
            )
        return [_document(row) for row in self.session.scalars(stmt.order_by(DocumentRow.id))]

    def person(self, user_id: int) -> Person | None:
        user = self.session.get(UserRow, user_id)
        return _person(user) if user else None

    def people(self) -> list[Person]:
        """Everybody one can pick: active, not the admin."""
        rows = self.session.scalars(
            select(UserRow)
            .where(UserRow.blocked_at.is_(None), UserRow.role != Role.ADMIN)
            .order_by(UserRow.last_name, UserRow.first_name, UserRow.login)
        )
        return [_person(u) for u in rows]

    def names(self, ids: set[int]) -> dict[int, str]:
        if not ids:
            return {}
        rows = self.session.execute(
            select(DocumentRow.id, DocumentRow.number).where(DocumentRow.id.in_(ids))
        )
        return {i: n for i, n in rows}

    def restore(self, document_id: int, snapshot: dict[str, object]) -> None:
        """Puts back what ``snapshot`` kept: the columns ``save`` writes (stage2-roles.md, 10)."""
        row = self.session.get_one(DocumentRow, document_id)
        for column, value in snapshot.items():
            if column in ("doc_date", "dept_deadline") and value is not None:
                value = date.fromisoformat(str(value))
            elif column == "done_at" and value is not None:
                value = datetime.fromisoformat(str(value))
            setattr(row, column, value)
        self.session.flush()

    def delete(self, document_id: int) -> None:
        """Only «Скасувати» right after the registration: nothing refers to it yet (rule 13)."""
        # in SQL: the database's ON DELETE CASCADE takes the розпис along
        self.session.execute(delete(DocumentRow).where(DocumentRow.id == document_id))

    @staticmethod
    def _write(row: DocumentRow, document: Document) -> None:
        row.chief_id = document.chief.id if document.chief else None
        row.executor_id = document.executor.id if document.executor else None
        row.dept_deadline = document.dept_deadline
        row.review = document.review
        row.classification_id = document.fields.classification_id
        row.summary = document.fields.summary
        row.copy_number = document.fields.copy_number
        row.sheets = document.fields.sheets
        row.result_id = document.fields.result_id
        row.prepared_id = document.fields.prepared_id
        row.note = document.note
        row.done_at = document.done_at
        row.urgent = document.urgent


def _documents() -> Select[DocumentRow]:
    return select(DocumentRow).options(
        selectinload(DocumentRow.addressees).selectinload(DocumentAddresseeRow.user),
        selectinload(DocumentRow.chief),
        selectinload(DocumentRow.executor),
    )


def _scope(stmt: Select[DocumentRow], actor: Actor, *, mine: bool = False) -> Select[DocumentRow]:
    """Who sees what: the same people as ``rules.sees``, in SQL."""
    me = actor.user_id
    if mine:
        return stmt.where(DocumentRow.executor_id == me)
    if actor.role in (Role.SUPERCHIEF, Role.ADMIN):
        return stmt
    chief_of = exists().where(
        DocumentAddresseeRow.document_id == DocumentRow.id,
        DocumentAddresseeRow.user_id == me,
        DocumentAddresseeRow.as_chief,
    )
    prepared = DocumentRow.kind == DocKind.PREPARED
    ways = [DocumentRow.executor_id == me, prepared & (DocumentRow.chief_id == me)]
    if actor.role is Role.CHIEF:  # one who stopped being a начальник sees no more
        ways.append((DocumentRow.kind == DocKind.INCOMING) & chief_of)
    return stmt.where(or_(*ways))


def snapshot(document: Document) -> dict[str, object]:
    """What ``save`` writes, as JSON values: the «before» that «Скасувати» puts back."""
    return {
        "doc_date": document.doc_date.isoformat(),
        "chief_id": document.chief.id if document.chief else None,
        "executor_id": document.executor.id if document.executor else None,
        "dept_deadline": document.dept_deadline.isoformat() if document.dept_deadline else None,
        "review": document.review.value,
        "classification_id": document.fields.classification_id,
        "summary": document.fields.summary,
        "copy_number": document.fields.copy_number,
        "sheets": document.fields.sheets,
        "result_id": document.fields.result_id,
        "prepared_id": document.fields.prepared_id,
        "note": document.note,
        "done_at": document.done_at.isoformat() if document.done_at else None,
    }


def _document(row: DocumentRow) -> Document:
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
        fields=Fields(
            row.classification_id,
            row.summary,
            row.copy_number,
            row.sheets,
            row.result_id,
            row.prepared_id,
        ),
        note=row.note,
        done_at=row.done_at,
        kind=row.kind,
        resolution_id=row.resolution_id,
        urgent=row.urgent,
    )


def _person(user: UserRow) -> Person:
    name = short_name(user.last_name, user.first_name, user.login)
    return Person(user.id, name, user.role, user.blocked_at is not None)


def _escape(words: str) -> str:
    return words.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
