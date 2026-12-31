"""A document — incoming or prepared: who may do what with it and when
(docs/contracts/two-chiefs.md, docs/contracts/prepared-and-cases.md).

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
MAX_SHEETS = 99_999
MAX_NUMBER = 64
PREPARED_PREFIX = "13/"

_OVERSEERS = (Role.SUPERCHIEF, Role.ADMIN)  # see everything, may do what the leading chief may


class DocKind(StrEnum):
    INCOMING = "incoming"  # вхідний: registered by the суперначальник
    PREPARED = "prepared"  # підготовлений: made by an employee, a record without review


class Review(StrEnum):
    OPEN = "open"
    DONE = "done"  # «Виконано», waits for a начальник
    APPROVED = "approved"


class State(StrEnum):
    UNASSIGNED = "unassigned"
    WORK = "work"
    REVIEW = "review"
    CLOSED = "closed"
    PREPARED = "prepared"

    @property
    def label(self) -> str:
        return {
            State.UNASSIGNED: "Без виконавця",
            State.WORK: "В роботі",
            State.REVIEW: "На перевірці",
            State.CLOSED: "Закрито",
            State.PREPARED: "Підготовлено",
        }[self]


@dataclass(frozen=True, slots=True)
class Person:
    id: int
    name: str
    role: Role
    blocked: bool = False
    chief_id: int | None = None  # whose відділ he is in


@dataclass(frozen=True, slots=True)
class Fields:
    """What the executor writes about the document."""

    classification_id: int | None = None  # гриф
    summary: str = ""  # стислий зміст
    copy_number: str = ""  # № примірника
    sheets: int | None = None  # аркуші
    result_id: int | None = None  # результат (incoming only)
    prepared_id: int | None = None  # the підготовлений made for it («Створено документ»)


@dataclass(frozen=True, slots=True)
class Document:
    id: int
    number: str
    doc_date: date
    super_deadline: date
    addressees: tuple[Person, ...]  # the розпис as it was made
    chiefs: tuple[Person, ...] = ()  # its начальники, those who still are ones
    chief: Person | None = None  # «начальник документа»: who took it and reviews it
    executor: Person | None = None
    dept_deadline: date | None = None
    review: Review = Review.OPEN
    fields: Fields = Fields()
    note: str = ""  # the last зауваження or причина; earlier ones are in the audit log
    done_at: datetime | None = None
    kind: DocKind = DocKind.INCOMING
    resolution_id: int | None = None
    urgent: bool = False  # «Терміново»: the суперначальник's mark (stages4-7.md, rules 1–3)
    summary_author_id: int | None = None  # who wrote the зміст first
    summary_editor: Person | None = None  # «ред.»: who changed it last, if not the author

    @property
    def due(self) -> date:
        """The deadline that counts: the відділ's, if the начальник set one."""
        return self.dept_deadline or self.super_deadline

    @property
    def state(self) -> State:
        if self.kind is DocKind.PREPARED:
            return State.PREPARED
        if self.executor is None:
            return State.UNASSIGNED
        return {
            Review.OPEN: State.WORK,
            Review.DONE: State.REVIEW,
            Review.APPROVED: State.CLOSED,
        }[self.review]

    @property
    def leader(self) -> Person | None:
        """``chief``, unless he is no longer a начальник: then any other of the розпис may act.
        A prepared one has no розпис: its начальник is the one the author chose."""
        if self.kind is DocKind.PREPARED:
            return self.chief
        return self.chief if self.chief in self.chiefs else None


def sees(document: Document, actor: Actor) -> bool:
    executor = document.executor
    if actor.role in _OVERSEERS or (executor is not None and executor.id == actor.user_id):
        return True
    # a начальник sees his відділ's documents, also those given to his people directly
    if actor.role is Role.CHIEF and executor is not None and executor.chief_id == actor.user_id:
        return True
    if document.kind is DocKind.PREPARED:  # the author and the начальник he chose
        return document.chief is not None and document.chief.id == actor.user_id
    return _chief(document, actor.user_id) is not None


def register(
    actor: Actor,
    number: str,
    doc_date: date,
    resolution_id: int | None,
    super_deadline: date,
    addressees: tuple[Person, ...],
    urgent: bool = False,
    summary: str = "",
) -> Document:
    """A new incoming document: only what the суперначальник writes. The розпис: начальники
    and at most one співробітник, who is then the executor at once (first-trial.md, rule 18)."""
    if actor.role not in _OVERSEERS:
        raise ForbiddenError("Реєструє вхідні суперначальник.")
    number = _text(number, "№", MAX_NUMBER).removeprefix("№").strip()  # the sign is always shown
    if not number:
        raise InputError("Впишіть № документа.")
    if super_deadline < doc_date:
        raise InputError("Строк не може бути раніше за дату документа.")
    if not addressees:
        raise InputError("Оберіть, кому розписати документ.")
    if len({p.id for p in addressees}) != len(addressees):
        raise InputError("Людина двічі в розписі.")
    for person in addressees:
        if person.blocked:
            raise InputError(f"{person.name}: обліковий запис заблоковано.")
    chiefs = tuple(p for p in addressees if p.role is Role.CHIEF)
    users = [p for p in addressees if p.role is Role.USER]
    if len(users) > 1 or len(chiefs) + len(users) != len(addressees):
        raise InputError("Розпис: начальники й не більше одного співробітника.")
    executor = users[0] if users else None
    chief: Person | None = None
    if executor and chiefs:  # who reviews: his own начальник, or the first one picked
        chief = next((p for p in chiefs if p.id == executor.chief_id), chiefs[0])
    document = Document(
        id=0,
        number=number,
        doc_date=doc_date,
        super_deadline=super_deadline,
        addressees=addressees,
        chiefs=chiefs,
        chief=chief,
        executor=executor,
        resolution_id=resolution_id,
        urgent=urgent,
    )
    return _with_fields(document, actor, _checked_fields(Fields(summary=summary), prepared=False))


def not_past(deadline: date | None, today: date, limit: date | None = None) -> None:
    """A deadline given now is today or later. ``limit`` (the суперначальник's) always fits: when
    it is over already, the відділ's can only be the same."""
    if deadline is not None and deadline < min(today, limit or today):
        raise InputError("Строк не може бути раніше за сьогодні.")


def mark_urgent(document: Document, actor: Actor, urgent: bool) -> Document:
    """Only the суперначальник, only an incoming one; a closed one keeps its mark."""
    if actor.role not in _OVERSEERS:
        raise ForbiddenError("«Терміново» позначає суперначальник.")
    if document.kind is DocKind.PREPARED:
        raise InputError("Підготовлений не позначають «Терміново».")
    return replace(document, urgent=urgent)


def move_deadline(document: Document, actor: Actor, deadline: date, today: date) -> Document:
    """The суперначальник moves the general deadline, a начальник only his відділ's."""
    if document.kind is DocKind.PREPARED:
        raise InputError("Підготовлений не має строку.")
    general = actor.role in _OVERSEERS
    if general:
        _require_state(document, State.UNASSIGNED, State.WORK, State.REVIEW)
    else:
        _require_state(document, State.WORK, State.REVIEW)
        _leads(document, actor)
    not_past(deadline, today, None if general else document.super_deadline)
    if deadline < document.doc_date:
        raise InputError("Строк не може бути раніше за дату документа.")
    if general:
        dept = document.dept_deadline
        kept = dept if dept and dept < deadline else None  # a later one makes no sense any more
        return replace(document, super_deadline=deadline, dept_deadline=kept)
    if deadline > document.super_deadline:
        limit = f"{document.super_deadline:%d.%m.%Y}"
        raise InputError(f"Строк відділу не може бути пізніше за {limit}.")
    same = deadline == document.super_deadline
    return replace(document, dept_deadline=None if same else deadline)


def prepared_number(value: str) -> str:
    """«412» or «13/412» → «13/412»: the prefix is the system's, the rest is from the РСВ."""
    value = _text(value, "№", MAX_NUMBER - len(PREPARED_PREFIX))
    value = value.removeprefix(PREPARED_PREFIX).strip()
    if not value or " " in value:
        raise InputError("Впишіть номер з журналу РСВ — те, що після «13/».")
    return PREPARED_PREFIX + value


def create_prepared(
    actor: Actor, author: Person, number: str, doc_date: date, chief: Person, fields: Fields
) -> Document:
    """A підготовлений. A начальник who makes one is his own начальник."""
    if author.id != actor.user_id or author.role not in (Role.USER, Role.CHIEF):
        raise ForbiddenError("Підготовлені створюють співробітники і начальники.")
    if author.role is Role.CHIEF:
        chief = author
    _check_chief(chief)
    document = Document(
        id=0,
        number=prepared_number(number),
        doc_date=doc_date,
        super_deadline=doc_date,  # no deadline: a record; the column is required
        addressees=(),
        chief=chief,
        executor=author,
        review=Review.APPROVED,
        kind=DocKind.PREPARED,
    )
    return _with_fields(document, actor, _checked_fields(fields, prepared=True))


def edit_prepared(
    document: Document, actor: Actor, doc_date: date, chief: Person, fields: Fields
) -> Document:
    """The author changes his record; the суперначальник and the admin may too."""
    if document.kind is not DocKind.PREPARED:
        raise ConflictError("Це не підготовлений документ.")
    author = document.executor
    if actor.role not in _OVERSEERS and (author is None or author.id != actor.user_id):
        raise ForbiddenError("Змінює підготовлений лише його автор.")
    if author is not None and author.role is Role.CHIEF:
        chief = author
    if chief != document.chief:
        _check_chief(chief)
    document = replace(document, doc_date=doc_date, chief=chief)
    return _with_fields(document, actor, _checked_fields(fields, prepared=True))


def _check_chief(chief: Person) -> None:
    if chief.role is not Role.CHIEF:
        raise InputError("Оберіть начальника зі списку начальників.")
    if chief.blocked:
        raise InputError(f"{chief.name}: обліковий запис заблоковано.")


def assign(
    document: Document,
    actor: Actor,
    executor: Person,
    dept_deadline: date | None = None,
) -> Document:
    """The first executor. A начальник who names himself: «Виконаю сам»."""
    if document.executor is not None:
        if document.chief is not None and document.chief != document.executor:
            name = document.chief.name
            raise ConflictError(f"Виконавця вже призначив {name}", name)
        raise ConflictError(f"Виконавця вже призначено: {document.executor.name}")
    return _with_executor(document, actor, executor, dept_deadline)


def reassign(
    document: Document, actor: Actor, executor: Person, dept_deadline: date | None = None
) -> Document:
    """Another executor; the work starts again, what is filled in stays. So does the deadline,
    unless a new one is given."""
    _require_state(document, State.WORK, State.REVIEW)
    _leads(document, actor)
    if document.executor is not None and document.executor.id == executor.id:
        raise InputError(f"{executor.name} вже виконавець.")
    return _back_to_work(_with_executor(document, actor, executor, dept_deadline))


def fill(document: Document, actor: Actor, fields: Fields) -> Document:
    """The form as the executor saved it: what he emptied becomes empty."""
    _require_state(document, State.WORK)
    _executes(document, actor)
    return _with_fields(document, actor, _checked_fields(fields, prepared=False))


def _checked_fields(fields: Fields, *, prepared: bool) -> Fields:
    if fields.sheets is not None and not 1 <= fields.sheets <= MAX_SHEETS:
        raise InputError(f"Аркушів: від 1 до {MAX_SHEETS}.")
    if prepared and (fields.result_id is not None or fields.prepared_id is not None):
        raise InputError("У підготовленого немає результату.")
    return replace(
        fields,
        summary=_text(fields.summary, "зміст", MAX_SUMMARY),
        copy_number=_text(fields.copy_number, "номер примірника", MAX_COPY_NUMBER),
    )


def complete(document: Document, actor: Actor, now: datetime) -> Document:
    """«Виконано». A начальник who did it himself has nobody to review him."""
    _require_state(document, State.WORK)
    _executes(document, actor)
    if not document.fields.summary:
        raise InputError("Впишіть стислий зміст — без нього «Виконано» не спрацює.")
    alone = document.leader == document.executor
    return replace(document, review=Review.APPROVED if alone else Review.DONE, done_at=now)


def approve(document: Document, actor: Actor) -> Document:
    _require_state(document, State.REVIEW)
    _reviews(document, actor)
    return replace(document, review=Review.APPROVED)


def send_back(document: Document, actor: Actor, note: str) -> Document:
    _require_state(document, State.REVIEW)
    _reviews(document, actor)
    return _back_to_work(replace(document, note=_note(note, "Напишіть, що виправити.")))


def reopen(document: Document, actor: Actor, reason: str) -> Document:
    _require_state(document, State.CLOSED)
    _leads(document, actor)
    return _back_to_work(replace(document, note=_note(reason, "Напишіть, чому відкриваєте знову.")))


# --- the rules the actions share ------------------------------------------------------


def _require_state(document: Document, *states: State) -> None:
    if document.state not in states:
        raise ConflictError(f"Документ уже в іншому стані: «{document.state.label}».")


def _leads(document: Document, actor: Actor) -> None:
    """The leading начальник; nobody leads: any начальник of the розпис. And the overseers."""
    if actor.role in _OVERSEERS:
        return
    person = _chief(document, actor.user_id)
    if person is None or document.leader not in (None, person):
        raise ForbiddenError("Це може зробити лише начальник, який веде документ.")


def _reviews(document: Document, actor: Actor) -> None:
    _leads(document, actor)
    if document.executor is not None and document.executor.id == actor.user_id:
        raise ForbiddenError("Свою роботу не перевіряють: це зробить хтось інший.")


def _executes(document: Document, actor: Actor) -> None:
    if document.executor is None or document.executor.id != actor.user_id:
        raise ForbiddenError("Це може зробити лише виконавець.")


def _chief(document: Document, user_id: int | None) -> Person | None:
    return next((p for p in document.chiefs if p.id == user_id), None)


def _with_executor(
    document: Document, actor: Actor, executor: Person, dept_deadline: date | None
) -> Document:
    """Names the executor and says who leads from now on."""
    _leads(document, actor)
    if executor.blocked:
        raise InputError(f"{executor.name}: обліковий запис заблоковано.")
    if executor.role is Role.CHIEF:
        if actor.role not in _OVERSEERS and executor.id != actor.user_id:
            raise ForbiddenError("Передати документ іншому начальнику може лише суперначальник.")
        if executor not in document.chiefs:
            raise InputError("Передати документ можна лише начальникові з розпису.")
        if dept_deadline is not None:
            raise InputError("Строк відділу дають, коли призначають співробітника.")
        return replace(document, executor=executor, chief=executor)
    if executor.role is not Role.USER:
        raise InputError("Виконавцем може бути лише співробітник або начальник.")
    if dept_deadline is not None and dept_deadline > document.super_deadline:
        limit = f"{document.super_deadline:%d.%m.%Y}"
        raise InputError(f"Строк відділу не може бути пізніше за {limit}.")
    if dept_deadline is not None and dept_deadline < document.doc_date:
        raise InputError("Строк відділу не може бути раніше за дату документа.")
    return replace(
        document,
        executor=executor,
        chief=_chief(document, actor.user_id) or document.leader,
        dept_deadline=dept_deadline or document.dept_deadline,
    )


def _with_fields(document: Document, actor: Actor, fields: Fields) -> Document:
    """New fields, and whose the зміст is now (redesign.md, rule 5)."""
    after = replace(document, fields=fields)
    if fields.summary == document.fields.summary:
        return after
    if not fields.summary:
        return replace(after, summary_author_id=None, summary_editor=None)
    if not document.fields.summary:
        return replace(after, summary_author_id=actor.user_id, summary_editor=None)
    if document.summary_author_id is None:  # written before 0.7: nobody knows by whom
        return after
    own = document.summary_author_id == actor.user_id
    editor = None if own else Person(actor.user_id or 0, "", actor.role)
    return replace(after, summary_editor=editor)  # the name comes back from the database


def _back_to_work(document: Document) -> Document:
    return replace(document, review=Review.OPEN, done_at=None)


def _text(value: str, what: str, limit: int) -> str:
    # PostgreSQL text holds neither NUL nor half a surrogate pair
    value = value.replace("\0", "").encode("utf-8", "ignore").decode().strip()
    if len(value) > limit:
        raise InputError(f"Задовго: {what} — до {limit} символів.")
    return value


def _note(value: str, missing: str) -> str:
    value = _text(value, "текст", MAX_NOTE)
    if not value:
        raise InputError(missing)
    return value
