"""Documents in the database (docs/contracts/two-chiefs.md, prepared-and-cases.md)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from sqlalchemy import ColumnElement, Select, case, delete, exists, func, or_, select, true
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from dilovod.domain.audit import Actor, Role
from dilovod.domain.documents import DocKind, Document, Fields, Person, Review
from dilovod.domain.errors import InputError
from dilovod.domain.users import short_name
from dilovod.infrastructure.db.models import (
    CaseRow,
    DocumentAddresseeRow,
    DocumentRow,
    FilingRow,
    UserRow,
)
from dilovod.infrastructure.db.session import NotFoundError

TODAY: ColumnElement[date] = func.date(func.timezone("Europe/Kyiv", func.now()))
DUE = func.coalesce(DocumentRow.dept_deadline, DocumentRow.super_deadline)
_INCOMING = DocumentRow.kind == DocKind.INCOMING
_OPEN = _INCOMING & (DocumentRow.review != Review.APPROVED)
_WORK = _INCOMING & (DocumentRow.review == Review.OPEN) & DocumentRow.executor_id.is_not(None)
# the tabs of «Реєстр»: «прострочено» is taken out of «в роботі», so the numbers add up
TABS: dict[str, ColumnElement[bool]] = {
    "all": true(),
    "open": _OPEN,
    "today": _INCOMING & (func.date(func.timezone("Europe/Kyiv", DocumentRow.created_at)) == TODAY),
    "unassigned": _OPEN & DocumentRow.executor_id.is_(None),
    "late": _WORK & (DUE < TODAY),
    "work": _WORK & (DUE >= TODAY),
    "review": _INCOMING & (DocumentRow.review == Review.DONE),
    "closed": _INCOMING & (DocumentRow.review == Review.APPROVED),
    "prepared": DocumentRow.kind == DocKind.PREPARED,
}
_RANK = case(
    (_OPEN & DocumentRow.urgent, 0),
    (TABS["unassigned"], 1),
    (TABS["late"], 2),
    (TABS["review"], 3),
    (TABS["work"], 4),
    (TABS["prepared"], 5),
    else_=6,
)
_NAME = (
    select(UserRow.last_name)
    .where(UserRow.id == DocumentRow.executor_id)
    .correlate(DocumentRow)
    .scalar_subquery()
)
_CASE = (
    select(CaseRow.number)
    .join(FilingRow, FilingRow.case_id == CaseRow.id)
    .where(FilingRow.document_id == DocumentRow.id)
    .correlate(DocumentRow)
    .scalar_subquery()
)
SORTS: dict[str, Any] = {
    "state": _RANK,
    "number": DocumentRow.number,
    "date": DocumentRow.doc_date,
    "summary": func.lower(DocumentRow.summary),
    "who": _NAME,
    "due": DUE,
    "case": _CASE,
}


@dataclass(frozen=True, slots=True)
class Filter:
    """What «Реєстр» asks for (redesign.md, rules 7–8). ``tab``, ``sort``: a key above."""

    kind: DocKind | None = None
    tab: str = "all"
    query: str = ""
    who: tuple[int, ...] = ()  # one of these is its виконавець
    start: date | None = None
    end: date | None = None
    sort: str = "state"
    descending: bool = False


@dataclass(slots=True)
class Load:
    """«Люди»: what one person has now, and what he did in the period."""

    person: Person
    work: int = 0
    late: int = 0
    review: int = 0
    closed: int = 0
    on_time: int = 0  # of the closed ones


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

    def same_number(self, document: Document) -> Document | None:
        """The incoming with this № in the journal of the same year. The lock holds till the end of
        the transaction: of two registered at once the second waits and finds the first."""
        self.session.execute(select(func.pg_advisory_xact_lock(func.hashtext("incoming number"))))
        row = self.session.scalar(
            _documents()
            .where(_INCOMING, func.lower(DocumentRow.number) == document.number.lower())
            .where(func.extract("year", DocumentRow.doc_date) == document.doc_date.year)
            .limit(1)
        )
        return _document(row) if row else None

    def save(self, document: Document) -> Document:
        """What the actions change; the registration fields and the розпис are not among it.
        Comes back as the database has it."""
        row = self.session.get_one(DocumentRow, document.id)
        row.doc_date = document.doc_date  # a prepared one's author may correct it
        row.super_deadline = document.super_deadline  # the суперначальник may move it
        self._write(row, document)
        self.session.flush()
        self.session.expire(row)
        return _document(row)

    def find(
        self, actor: Actor, wanted: Filter, *, limit: int | None = None, offset: int = 0
    ) -> list[Document]:
        """One page of what the person sees (the same people as ``rules.sees``)."""
        by = SORTS[wanted.sort]
        first = by.desc().nulls_last() if wanted.descending else by.asc().nulls_last()
        urgent = (_OPEN & DocumentRow.urgent).desc()
        # inside one стан: open ones by the deadline, the rest newest first
        soon = case((_OPEN, DUE)).asc().nulls_last()
        stmt = (
            _filtered(_scope(_documents(), actor), wanted)
            .where(TABS[wanted.tab])
            # by the deadline an urgent one is still first (stages4-7.md, rule 2)
            .order_by(
                *([urgent] if wanted.sort == "due" else []),
                first,
                soon,
                DocumentRow.doc_date.desc(),
                DocumentRow.id.desc(),
            )
            .limit(limit)
            .offset(offset)
        )
        return [_document(row) for row in self.session.scalars(stmt)]

    def counts(self, actor: Actor, wanted: Filter) -> dict[str, int]:
        """The number on every tab, with the same search and filters."""
        numbers = [func.count().filter(where).label(tab) for tab, where in TABS.items()]
        stmt = _filtered(_scope(select(*numbers).select_from(DocumentRow), actor), wanted)
        return dict(self.session.execute(stmt).one()._mapping)

    def desk(self, actor: Actor) -> list[Document]:
        """Every open incoming one he has to do with: «Робочий стіл» sorts them into its tabs."""
        stmt = _scope(_documents(), actor).where(_OPEN)
        stmt = stmt.order_by(DUE, DocumentRow.id)
        return [_document(row) for row in self.session.scalars(stmt)]

    def loads(self) -> dict[int, int]:
        """How many documents each person has «В роботі» as the виконавець."""
        rows = self.session.execute(
            select(DocumentRow.executor_id, func.count())
            .where(_WORK)
            .group_by(DocumentRow.executor_id)
        )
        return {i: n for i, n in rows if i is not None}

    def workload(self, actor: Actor, start: date | None, end: date | None) -> list[Load]:
        """«Люди»: of the documents he sees; also his people who have none."""
        period = _between(start, end)
        done_day = func.date(func.timezone("Europe/Kyiv", DocumentRow.done_at))
        numbers = [func.count().filter(TABS[t]) for t in ("late", "review")]
        stmt = (
            _scope(
                select(
                    DocumentRow.executor_id,
                    func.count().filter(_WORK),
                    *numbers,
                    func.count().filter(TABS["closed"] & period),
                    func.count().filter(TABS["closed"] & period & (done_day <= DUE)),
                ).select_from(DocumentRow),
                actor,
            )
            .where(_INCOMING, DocumentRow.executor_id.is_not(None))
            .group_by(DocumentRow.executor_id)
        )
        found = {row[0]: row[1:] for row in self.session.execute(stmt)}
        own = UserRow.blocked_at.is_(None) & UserRow.role.in_((Role.USER, Role.CHIEF))
        if actor.role is Role.CHIEF:
            own &= or_(UserRow.chief_id == actor.user_id, UserRow.id == actor.user_id)
        users = self.session.scalars(select(UserRow).where(or_(own, UserRow.id.in_(found))))
        loads = [Load(_person(u), *found.get(u.id, ())) for u in users]
        return sorted(loads, key=lambda x: x.person.name)

    def reminders(self, user_id: int) -> list[tuple[int, str, date, bool]]:
        """(document, №, deadline, overdue): what a person must hear about — his work due
        tomorrow or overdue, and a начальник's overdue ones."""
        doing = DocumentRow.executor_id == user_id
        leading = (DocumentRow.chief_id == user_id) | _of_department(user_id)
        rows = self.session.execute(
            select(DocumentRow.id, DocumentRow.number, DUE, DUE < TODAY).where(
                _WORK,
                or_(doing & (DUE < TODAY), doing & (DUE == TODAY + 1), leading & (DUE < TODAY)),
            )
        )
        return [(i, n, d, late) for i, n, d, late in rows]

    def due(self, actor: Actor, start: date, end: date) -> list[Document]:
        """«Календар» (stages4-7.md, rules 5–6): incoming ones not closed, due in [start, end]."""
        stmt = _scope(_documents(), actor).where(_OPEN, DUE.between(start, end))
        return [_document(row) for row in self.session.scalars(stmt.order_by(DUE, DocumentRow.id))]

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

    def today(self) -> date:
        """The office's day: the server's clock is in UTC, two or three hours behind."""
        return self.session.execute(select(TODAY)).scalar_one()

    def superchiefs(self) -> set[int]:
        return set(
            self.session.scalars(
                select(UserRow.id).where(
                    UserRow.role == Role.SUPERCHIEF, UserRow.blocked_at.is_(None)
                )
            )
        )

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
            if column in ("doc_date", "super_deadline", "dept_deadline") and value is not None:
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
        row.summary_author_id = document.summary_author_id
        row.summary_editor_id = document.summary_editor.id if document.summary_editor else None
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
        selectinload(DocumentRow.summary_editor),
    )


def _of_department(chief_id: int | None) -> ColumnElement[bool]:
    """Done by his people, whoever gave it to them."""
    return DocumentRow.executor_id.in_(select(UserRow.id).where(UserRow.chief_id == chief_id))


def _between(start: date | None, end: date | None) -> ColumnElement[bool]:
    where: ColumnElement[bool] = true()
    if start is not None:
        where &= DocumentRow.doc_date >= start
    if end is not None:
        where &= DocumentRow.doc_date <= end
    return where


def _filtered[S: Select[*tuple[Any, ...]]](stmt: S, wanted: Filter) -> S:
    stmt = stmt.where(_between(wanted.start, wanted.end))
    if wanted.kind is not None:
        stmt = stmt.where(DocumentRow.kind == wanted.kind)
    if wanted.who:
        stmt = stmt.where(DocumentRow.executor_id.in_(wanted.who))
    if words := wanted.query.strip().removeprefix("№").strip():
        like = f"%{_escape(words)}%"
        named = select(UserRow.id).where(UserRow.last_name.ilike(like))
        stmt = stmt.where(
            or_(
                DocumentRow.number.ilike(like),
                DocumentRow.summary.ilike(like),
                DocumentRow.executor_id.in_(named),
                _CASE.ilike(like),
            )
        )
    return stmt


def seen_by(actor: Actor) -> ColumnElement[bool]:
    """Who sees what: the same people as ``rules.sees``, in SQL."""
    me = actor.user_id
    if actor.role in (Role.SUPERCHIEF, Role.ADMIN):
        return true()
    chief_of = exists().where(
        DocumentAddresseeRow.document_id == DocumentRow.id,
        DocumentAddresseeRow.user_id == me,
        DocumentAddresseeRow.as_chief,
    )
    prepared = DocumentRow.kind == DocKind.PREPARED
    ways = [DocumentRow.executor_id == me, prepared & (DocumentRow.chief_id == me)]
    if actor.role is Role.CHIEF:  # one who stopped being a начальник sees no more
        ways += [(DocumentRow.kind == DocKind.INCOMING) & chief_of, _of_department(me)]
    return or_(*ways)


def _scope[S: Select[*tuple[Any, ...]]](stmt: S, actor: Actor) -> S:
    return stmt.where(seen_by(actor))


def snapshot(document: Document) -> dict[str, object]:
    """What ``save`` writes, as JSON values: the «before» that «Скасувати» puts back."""
    return {
        "doc_date": document.doc_date.isoformat(),
        "super_deadline": document.super_deadline.isoformat(),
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
        "summary_author_id": document.summary_author_id,
        "summary_editor_id": document.summary_editor.id if document.summary_editor else None,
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
        summary_author_id=row.summary_author_id,
        summary_editor=_person(row.summary_editor) if row.summary_editor else None,
    )


def _person(user: UserRow) -> Person:
    name = short_name(user.last_name, user.first_name, user.login)
    return Person(user.id, name, user.role, user.blocked_at is not None, user.chief_id)


def _escape(words: str) -> str:
    return words.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
