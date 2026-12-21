"""Довідники in the database (ADR-0008)."""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from dilovod.domain.dictionaries import Item, Kind
from dilovod.domain.errors import InputError
from dilovod.infrastructure.db.models import DictionaryItemRow
from dilovod.infrastructure.db.session import NotFoundError

TAKEN = "Таке значення в цьому довіднику вже є."


class Dictionaries:
    def __init__(self, session: Session) -> None:
        self.session = session

    def items(self, kind: Kind | None = None, *, with_inactive: bool = False) -> list[Item]:
        """By list, then by name with numbers as numbers («Відділ 2» before «Відділ 11»)."""
        query = select(DictionaryItemRow).order_by(DictionaryItemRow.kind, DictionaryItemRow.name)
        if kind is not None:
            query = query.where(DictionaryItemRow.kind == kind)
        if not with_inactive:
            query = query.where(DictionaryItemRow.active)
        return [_item(row) for row in self.session.scalars(query)]

    def get(self, item_id: int) -> Item:
        return _item(self._row(item_id))

    def add(self, kind: Kind, name: str) -> Item:
        row = DictionaryItemRow(kind=kind, name=name)
        self._save(row)
        return _item(row)

    def rename(self, item_id: int, name: str) -> Item:
        row = self._row(item_id)
        row.name = name
        self._save(row)
        return _item(row)

    def set_active(self, item_id: int, active: bool) -> Item:
        row = self._row(item_id)
        row.active = active
        return _item(row)

    def names(self, kind: Kind) -> set[str]:
        """Lower-cased, every value including switched off ones (the seed skips them all)."""
        rows = self.session.scalars(
            select(func.lower(DictionaryItemRow.name)).where(DictionaryItemRow.kind == kind)
        )
        return set(rows)

    def _row(self, item_id: int) -> DictionaryItemRow:
        row = self.session.get(DictionaryItemRow, item_id, with_for_update=True)
        if row is None:
            raise NotFoundError(f"dictionary item {item_id}")
        return row

    def _save(self, row: DictionaryItemRow) -> None:
        """The unique index decides «already there», also between two admins at once."""
        try:
            with self.session.begin_nested():
                self.session.add(row)
                self.session.flush()
        except IntegrityError as exc:
            raise InputError(TAKEN) from exc


def _item(row: DictionaryItemRow) -> Item:
    return Item(row.id, row.kind, row.name, row.active)
