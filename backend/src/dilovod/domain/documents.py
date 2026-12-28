"""An incoming document: who may do what with it and when (docs/contracts/two-chiefs.md).

Every action takes the document as it is and returns it as it becomes, or refuses:
``ConflictError`` — not in this state any more, ``ForbiddenError`` — not this person,
``InputError`` — something is missing. The caller reads the document under a row lock.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import date, datetime
from enum import StrEnum

from dilovod.domain.audit import Actor, Role
from dilovod.domain.errors import ConflictError, ForbiddenError, InputError

MAX_NOTE = 3000
MAX_SUMMARY = 3000
MAX_COPY_NUMBER = 32

_ABOVE = (Role.SUPERCHIEF, Role.ADMIN)  # see everything, may do what the leading chief may


class Review(StrEnum):
    OPEN = "open"
    DONE = "done"  # «Виконано», waits for a начальник
    APPROVED = "approved"


class State(StrEnum):
    UNASSIGNED = "unassigned"
    WORK = "work"
    REVIEW = "review"
    CLOSED = "closed"

    @property
    def label(self) -> str:
        return {
            State.UNASSIGNED: "Без виконавця",
            State.WORK: "В роботі",
            State.REVIEW: "На перевірці",
            State.CLOSED: "Закрито",
        }[self]


@dataclass(frozen=True, slots=True)
class Person:
    id: int
    name: str
    role: Role
    blocked: bool = False


@dataclass(frozen=True, slots=True)
class Document:
    id: int
    number: str
    doc_date: date
    super_deadline: date
    addressees: tuple[Person, ...]  # the розпис: начальники, or one співробітник
    chief: Person | None = None  # «начальник документа»: who took it and reviews it
    executor: Person | None = None
    dept_deadline: date | None = None
    review: Review = Review.OPEN
    classification_id: int | None = None
    summary: str = ""
    copy_number: str = ""
    sheets: int | None = None
    note: str = ""  # the last зауваження or причина; earlier ones are in the audit log
    done_at: datetime | None = None

    @property
    def state(self) -> State:
        if self.executor is None:
            return State.UNASSIGNED
        return {
            Review.OPEN: State.WORK,
            Review.DONE: State.REVIEW,
            Review.APPROVED: State.CLOSED,
        }[self.review]

    @property
    def chiefs(self) -> dict[int, Person]:
        return {p.id: p for p in self.addressees if p.role is Role.CHIEF}


def sees(document: Document, actor: Actor) -> bool:
    executor = document.executor
    return (
        actor.role in _ABOVE
        or actor.user_id in document.chiefs
        or (executor is not None and executor.id == actor.user_id)
    )


def assign(
    document: Document, actor: Actor, executor: Person, dept_deadline: date | None = None
) -> Document:
    """The first executor. A начальник who names himself: «Виконаю сам»."""
    if document.executor is not None:
        if document.chief is not None:
            name = document.chief.name
            raise ConflictError(f"Виконавця вже призначив {name}", name)
        raise ConflictError(f"Виконавця вже призначено: {document.executor.name}")
    document = _with_executor(document, actor, executor)
    if dept_deadline is not None:
        if actor.role is not Role.CHIEF or executor.role is not Role.USER:
            raise InputError("Строк відділу дає начальник, коли призначає співробітника.")
        if dept_deadline > document.super_deadline:
            limit = f"{document.super_deadline:%d.%m.%Y}"
            raise InputError(f"Строк відділу не може бути пізніше за {limit}.")
    return replace(document, dept_deadline=dept_deadline)


def reassign(document: Document, actor: Actor, executor: Person) -> Document:
    """Another executor; the work starts again, what is filled in stays."""
    _in(document, State.WORK, State.REVIEW)
    _leads(document, actor)
    if document.executor is not None and document.executor.id == executor.id:
        raise InputError(f"{executor.name} вже виконавець.")
    return _back_to_work(_with_executor(document, actor, executor))


def fill(
    document: Document,
    actor: Actor,
    *,
    classification_id: int | None = None,
    summary: str | None = None,
    copy_number: str | None = None,
    sheets: int | None = None,
) -> Document:
    """What the executor writes; ``None``: not sent, stays as it is."""
    _in(document, State.WORK)
    _executes(document, actor)
    if sheets is not None and sheets < 1:
        raise InputError("Аркушів має бути щонайменше 1.")
    return replace(
        document,
        classification_id=(
            document.classification_id if classification_id is None else classification_id
        ),
        summary=document.summary if summary is None else _text(summary, "зміст", MAX_SUMMARY),
        copy_number=(
            document.copy_number
            if copy_number is None
            else _text(copy_number, "номер примірника", MAX_COPY_NUMBER)
        ),
        sheets=document.sheets if sheets is None else sheets,
    )


def complete(document: Document, actor: Actor, now: datetime) -> Document:
    """«Виконано». A начальник who did it himself has nobody to review him."""
    _in(document, State.WORK)
    _executes(document, actor)
    if not document.summary.strip():
        raise InputError("Впишіть стислий зміст — без нього «Виконано» не спрацює.")
    alone = document.chief is not None and document.chief.id == actor.user_id
    return replace(document, review=Review.APPROVED if alone else Review.DONE, done_at=now)


def approve(document: Document, actor: Actor) -> Document:
    _in(document, State.REVIEW)
    _leads(document, actor)
    return replace(document, review=Review.APPROVED)


def send_back(document: Document, actor: Actor, note: str) -> Document:
    _in(document, State.REVIEW)
    _leads(document, actor)
    return _back_to_work(replace(document, note=_note(note, "Напишіть, що виправити.")))


def reopen(document: Document, actor: Actor, reason: str) -> Document:
    _in(document, State.CLOSED)
    _leads(document, actor)
    return _back_to_work(replace(document, note=_note(reason, "Напишіть, чому відкриваєте знову.")))


# --- the rules the actions share ------------------------------------------------------


def _in(document: Document, *states: State) -> None:
    if document.state not in states:
        raise ConflictError(f"Документ уже в іншому стані: «{document.state.label}».")


def _leads(document: Document, actor: Actor) -> None:
    """The leading начальник; nobody leads yet: any начальник of the розпис. And those above."""
    if actor.role in _ABOVE:
        return
    free = document.chief is None or document.chief.id == actor.user_id
    if actor.user_id not in document.chiefs or not free:
        raise ForbiddenError("Це може зробити лише начальник, який веде документ.")


def _executes(document: Document, actor: Actor) -> None:
    if document.executor is None or document.executor.id != actor.user_id:
        raise ForbiddenError("Це може зробити лише виконавець.")


def _with_executor(document: Document, actor: Actor, executor: Person) -> Document:
    """Names the executor and says who leads from now on."""
    _leads(document, actor)
    if executor.blocked:
        raise InputError(f"{executor.name}: обліковий запис заблоковано.")
    if executor.role is Role.CHIEF:
        if actor.role not in _ABOVE and executor.id != actor.user_id:
            raise ForbiddenError("Передати документ іншому начальнику може лише суперначальник.")
        if executor.id not in document.chiefs:
            raise InputError("Передати документ можна лише начальникові з розпису.")
        return replace(document, executor=executor, chief=executor)
    if executor.role is not Role.USER:
        raise InputError("Виконавцем може бути лише співробітник або начальник.")
    chief = document.chief if actor.role in _ABOVE else document.chiefs[actor.user_id or 0]
    return replace(document, executor=executor, chief=chief)


def _back_to_work(document: Document) -> Document:
    return replace(document, review=Review.OPEN, done_at=None)


def _text(value: str, what: str, limit: int) -> str:
    value = value.strip()
    if len(value) > limit:
        raise InputError(f"Задовго: {what} — до {limit} символів.")
    return value


def _note(value: str, missing: str) -> str:
    value = _text(value, "текст", MAX_NOTE)
    if not value:
        raise InputError(missing)
    return value
