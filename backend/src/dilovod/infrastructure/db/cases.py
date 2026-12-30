"""Справи and filings in the database (docs/contracts/prepared-and-cases.md)."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased

from dilovod.domain.audit import Actor, Role
from dilovod.domain.cases import Case, Filing, Location
from dilovod.domain.documents import Document
from dilovod.domain.errors import InputError
from dilovod.infrastructure.db.documents import _document, _documents, _person, seen_by
from dilovod.infrastructure.db.models import CaseRow, DocumentRow, FilingRow, UserRow
from dilovod.infrastructure.db.session import NotFoundError


class Cases:
    def __init__(self, session: Session) -> None:
        self.session = session

    def get(self, case_id: int, *, lock: bool = False) -> Case:
        row = self.session.get(CaseRow, case_id, with_for_update=lock or None)
        if row is None:
            raise NotFoundError(f"case {case_id}")
        return _case(row)

    def add(self, case: Case) -> Case:
        row = CaseRow(
            number=case.number,
            title=case.title,
            classification_id=case.classification_id,
            responsible_id=case.responsible.id,
        )
        self.session.add(row)
        try:
            with self.session.begin_nested():
                self.session.flush()
        except IntegrityError as error:
            if "uq_cases_number" in str(error.orig):
                raise InputError(f"Справа № {case.number} уже є — оберіть її зі списку.") from error
            raise
        return _case(row)

    def set_responsible(self, case: Case) -> None:
        self.session.get_one(CaseRow, case.id).responsible_id = case.responsible.id

    def visible(self, actor: Actor) -> list[Case]:
        """The same people as ``sees_case``, by number."""
        responsible = aliased(UserRow)
        stmt = select(CaseRow).join(responsible, CaseRow.responsible)
        if actor.role not in (Role.SUPERCHIEF, Role.ADMIN):
            ways = [CaseRow.responsible_id == actor.user_id]
            if actor.role is Role.CHIEF:
                ways.append(responsible.chief_id == actor.user_id)
            stmt = stmt.where(or_(*ways))
        return [_case(row) for row in self.session.scalars(stmt.order_by(CaseRow.number))]

    def all(self) -> list[Case]:
        return [_case(r) for r in self.session.scalars(select(CaseRow).order_by(CaseRow.number))]

    def find(self, number: str) -> Case | None:
        row = self.session.scalar(
            select(CaseRow).where(func.lower(CaseRow.number) == number.strip().lower())
        )
        return _case(row) if row else None

    # --- filings ---

    def filing(self, document_id: int, *, lock: bool = False) -> Filing | None:
        row = self.session.get(FilingRow, document_id, with_for_update=lock or None)
        return _filing(row) if row else None

    def filings_of(self, document_ids: list[int]) -> dict[int, tuple[Filing, Case]]:
        if not document_ids:
            return {}
        rows = self.session.scalars(
            select(FilingRow).where(FilingRow.document_id.in_(document_ids))
        )
        return {row.document_id: (_filing(row), _case(row.case)) for row in rows}

    def in_case(self, case_id: int, actor: Actor) -> list[tuple[Filing, Document]]:
        """Its documents, those the person may see (``_shown``)."""
        rows = self.session.execute(
            _documents()
            .add_columns(FilingRow)
            .join(FilingRow, DocumentRow.id == FilingRow.document_id)
            .join(CaseRow, CaseRow.id == FilingRow.case_id)
            .where(FilingRow.case_id == case_id, _shown(actor))
            .order_by(FilingRow.volume.nulls_first(), DocumentRow.doc_date, DocumentRow.id)
        )
        return [(_filing(f), _document(d)) for d, f in rows]

    def numbers(self, case_ids: list[int], actor: Actor) -> dict[int, tuple[int, int]]:
        """Of each справа: how many documents still have no том or sheets, and how many in all."""
        if not case_ids:
            return {}
        rows = self.session.execute(
            select(
                FilingRow.case_id,
                func.count().filter(or_(FilingRow.volume.is_(None), FilingRow.sheets == "")),
                func.count(),
            )
            .join(CaseRow, CaseRow.id == FilingRow.case_id)
            .join(DocumentRow, DocumentRow.id == FilingRow.document_id)
            .where(FilingRow.case_id.in_(case_ids), _shown(actor))
            .group_by(FilingRow.case_id)
        )
        return {case_id: (waiting, count) for case_id, waiting, count in rows}

    def unfile(self, document_id: int) -> None:
        """«Скасувати» of the first filing: the document is in no справа again."""
        if row := self.session.get(FilingRow, document_id):
            self.session.delete(row)
            self.session.flush()

    def drop_if_empty(self, case_id: int) -> None:
        """«Скасувати» of a filing that started the справа takes the empty справа away too."""
        has = self.session.scalar(
            select(FilingRow.document_id).where(FilingRow.case_id == case_id).limit(1)
        )
        if has is None and (row := self.session.get(CaseRow, case_id)):
            self.session.delete(row)
            self.session.flush()

    def put(self, filing: Filing) -> None:
        row = self.session.get(FilingRow, filing.document_id)
        if row is None:
            row = FilingRow(document_id=filing.document_id)
            self.session.add(row)
        row.case_id = filing.case_id
        row.added_by = filing.added_by
        row.added_at = filing.added_at
        row.volume = filing.volume
        row.sheets = filing.sheets
        row.location = filing.location
        self.session.flush()


def _shown(actor: Actor) -> ColumnElement[bool]:
    """Which documents of a справа a person sees: his own; its відповідальний — every one, he
    writes their том and аркуші (but the зміст only of those he may see: CaseBook.get)."""
    return (CaseRow.responsible_id == actor.user_id) | seen_by(actor)


def filing_snapshot(filing: Filing | None) -> dict[str, object] | None:
    if filing is None:
        return None
    return {
        "case_id": filing.case_id,
        "added_by": filing.added_by,
        "added_at": filing.added_at.isoformat(),
        "volume": filing.volume,
        "sheets": filing.sheets,
        "location": filing.location.value,
    }


def filing_from(document_id: int, snap: dict[str, object]) -> Filing:
    return Filing(
        document_id,
        int(str(snap["case_id"])),
        int(str(snap["added_by"])),
        datetime.fromisoformat(str(snap["added_at"])),
        None if snap["volume"] is None else int(str(snap["volume"])),
        str(snap["sheets"]),
        Location(str(snap["location"])),
    )


def _case(row: CaseRow) -> Case:
    return Case(
        id=row.id,
        number=row.number,
        title=row.title,
        responsible=_person(row.responsible),
        classification_id=row.classification_id,
        responsible_chief_id=row.responsible.chief_id,
    )


def _filing(row: FilingRow) -> Filing:
    return Filing(
        row.document_id,
        row.case_id,
        row.added_by,
        row.added_at,
        row.volume,
        row.sheets,
        row.location,
    )
