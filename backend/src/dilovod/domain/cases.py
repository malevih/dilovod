"""Справи and what is filed in them (docs/contracts/prepared-and-cases.md, rules 12–16).

A document is in at most one справа. Who files it: its executor (incoming, while «В роботі») or
its author (prepared). The том, the sheets and where the copy is now: the справа's відповідальний.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime
from enum import StrEnum

from dilovod.domain.audit import Actor, Role
from dilovod.domain.documents import DocKind, Document, Person, State
from dilovod.domain.errors import ForbiddenError, InputError

MAX_CASE_NUMBER = 64
MAX_TITLE = 300
MAX_CASE_SHEETS = 32
MAX_VOLUME = 999

_OVERSEERS = (Role.SUPERCHIEF, Role.ADMIN)


class Location(StrEnum):
    IN_CASE = "in_case"
    WITHDRAWN = "withdrawn"
    TRANSFERRED = "transferred"
    DESTROYED = "destroyed"

    @property
    def label(self) -> str:
        return {
            Location.IN_CASE: "У справі",
            Location.WITHDRAWN: "Вилучено",
            Location.TRANSFERRED: "Передано",
            Location.DESTROYED: "Знищено",
        }[self]


@dataclass(frozen=True, slots=True)
class Case:
    id: int
    number: str
    title: str
    responsible: Person
    classification_id: int | None = None
    responsible_chief_id: int | None = None  # whose підлеглий the відповідальний is


@dataclass(frozen=True, slots=True)
class Filing:
    """A document in a справа. ``volume`` None, ``sheets`` empty: not filled in yet."""

    document_id: int
    case_id: int
    added_by: int
    added_at: datetime
    volume: int | None = None
    sheets: str = ""  # «14–15»: as written on the справа
    location: Location = Location.IN_CASE

    @property
    def waiting(self) -> bool:
        return self.volume is None or not self.sheets


def sees_case(case: Case, actor: Actor) -> bool:
    return (
        actor.role in _OVERSEERS
        or case.responsible.id == actor.user_id
        or (actor.role is Role.CHIEF and case.responsible_chief_id == actor.user_id)
    )


def new_case(
    actor: Actor, me: Person, number: str, title: str, classification_id: int | None
) -> Case:
    """Whoever files into it first starts it and is its відповідальний (rule 13)."""
    number = _text(number, "№ справи", MAX_CASE_NUMBER)
    title = _text(title, "назва справи", MAX_TITLE)
    if not number:
        raise InputError("Впишіть № справи.")
    if me.id != actor.user_id or me.role is Role.ADMIN:
        raise ForbiddenError("Справу заводить той, хто долучає до неї документ.")
    return Case(0, number, title, me, classification_id)


def change_responsible(case: Case, actor: Actor, person: Person) -> Case:
    if actor.role not in _OVERSEERS:
        raise ForbiddenError("Відповідального змінює суперначальник.")
    if person.blocked:
        raise InputError(f"{person.name}: обліковий запис заблоковано.")
    if person.role not in (Role.USER, Role.CHIEF):
        raise InputError("Відповідальним може бути співробітник або начальник.")
    return replace(case, responsible=person)


def file(
    document: Document, actor: Actor, case: Case, current: Filing | None, now: datetime
) -> Filing:
    """Puts the document in ``case``. Another справа: the том and sheets start empty."""
    executor = document.executor
    if executor is None or executor.id != actor.user_id:
        raise ForbiddenError("До справи долучає виконавець документа.")
    if document.kind is DocKind.INCOMING and document.state is not State.WORK:
        raise InputError("Долучити до справи можна, поки документ «В роботі».")
    if current is not None and current.case_id == case.id:
        return current
    return Filing(document.id, case.id, actor.user_id or 0, now)


def fill_filing(
    filing: Filing, case: Case, actor: Actor, volume: int | None, sheets: str, location: Location
) -> Filing:
    if actor.role not in _OVERSEERS and case.responsible.id != actor.user_id:
        raise ForbiddenError("Том і аркуші дописує відповідальний за справу.")
    if volume is not None and not 1 <= volume <= MAX_VOLUME:
        raise InputError(f"Том: від 1 до {MAX_VOLUME}.")
    return replace(
        filing,
        volume=volume,
        sheets=_text(sheets, "аркуші", MAX_CASE_SHEETS),
        location=location,
    )


def _text(value: str, what: str, limit: int) -> str:
    value = value.replace("\0", "").encode("utf-8", "ignore").decode().strip()
    if len(value) > limit:
        raise InputError(f"Задовго: {what} — до {limit} символів.")
    return value
