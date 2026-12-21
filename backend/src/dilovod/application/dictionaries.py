"""Довідники (ADR-0008): everyone reads the active values; only the admin adds, renames and
switches them off or on. Every change goes to the audit log."""

from __future__ import annotations

from collections.abc import Mapping, Sequence

from sqlalchemy.orm import Session, sessionmaker

from dilovod.domain.audit import Actor, AuditAction
from dilovod.domain.dictionaries import Item, Kind, check_name
from dilovod.domain.errors import ForbiddenError
from dilovod.infrastructure.db.accounts import Accounts
from dilovod.infrastructure.db.dictionaries import Dictionaries
from dilovod.infrastructure.db.session import transaction


class DictionaryBook:
    def __init__(self, sessions: sessionmaker[Session]) -> None:
        self.sessions = sessions

    def items(self, actor: Actor, *, with_inactive: bool = False) -> list[Item]:
        """Switched off values: for the admin's page only."""
        with transaction(self.sessions) as session:
            return Dictionaries(session).items(with_inactive=with_inactive and actor.is_admin)

    def add(self, kind: Kind, name: str, actor: Actor) -> Item:
        _admin(actor)
        name = check_name(name)
        with transaction(self.sessions) as session:
            item = Dictionaries(session).add(kind, name)
            Accounts(session).record(
                actor.event(AuditAction.DICTIONARY_ADDED, f"dictionary:{item.id}", _said(item))
            )
        return item

    def change(self, item_id: int, actor: Actor, *, name: str | None, active: bool | None) -> Item:
        _admin(actor)
        new_name = check_name(name) if name is not None else None
        with transaction(self.sessions) as session:
            book = Dictionaries(session)
            before = book.get(item_id)
            item = before
            if new_name is not None and new_name != before.name:
                item = book.rename(item_id, new_name)
            if active is not None and active != before.active:
                item = book.set_active(item_id, active)
            if item != before:
                Accounts(session).record(
                    actor.event(
                        AuditAction.DICTIONARY_CHANGED,
                        f"dictionary:{item_id}",
                        _changes(before, item),
                    )
                )
        return item

    def seed(self, values: Mapping[Kind, Sequence[str]], actor: Actor) -> int:
        """The starting lists (installation): adds only what is missing, so it may run again.
        Returns how many were added."""
        added = 0
        with transaction(self.sessions) as session:
            book = Dictionaries(session)
            for kind, names in values.items():
                have = book.names(kind)
                for raw in names:
                    name = check_name(raw)
                    if name.lower() in have:
                        continue
                    item = book.add(kind, name)
                    have.add(name.lower())
                    Accounts(session).record(
                        actor.event(
                            AuditAction.DICTIONARY_ADDED, f"dictionary:{item.id}", _said(item)
                        )
                    )
                    added += 1
        return added


def _admin(actor: Actor) -> None:
    if not actor.is_admin:
        raise ForbiddenError("Лише для адміністратора.")


def _said(item: Item) -> str:
    return f"{item.kind.label}: {item.name}"


def _changes(before: Item, after: Item) -> str:
    parts = []
    if before.name != after.name:
        parts.append(f"{before.name} → {after.name}")
    if before.active != after.active:
        parts.append("увімкнено" if after.active else "вимкнено")
    return f"{after.kind.label}: " + "; ".join(parts)
