"""What people do with a document (docs/contracts/two-chiefs.md, prepared-and-cases.md). One action
is one transaction: lock the row, apply the rule, save, write to the audit log."""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import replace
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy.orm import Session, sessionmaker

from dilovod.domain import documents as rules
from dilovod.domain.audit import Actor, AuditAction, AuditEvent, Role
from dilovod.domain.dictionaries import Kind
from dilovod.domain.documents import DocKind, Document, Fields, Person, State
from dilovod.domain.errors import ConflictError, ForbiddenError, InputError
from dilovod.domain.stats import Report, report
from dilovod.infrastructure.db.accounts import Accounts
from dilovod.infrastructure.db.bell import Bell, Line
from dilovod.infrastructure.db.dictionaries import Dictionaries
from dilovod.infrastructure.db.documents import Documents, Filter, Load, snapshot
from dilovod.infrastructure.db.session import NotFoundError, transaction

FIELDS = {
    "classification_id": "гриф",
    "summary": "стислий зміст",
    "copy_number": "№ примірника",
    "sheets": "аркуші",
    "result_id": "результат",
    "prepared_id": "підготовлений",
}


# what «Скасувати» can undo (stage2-roles.md, rule 9); the filing actions keep their own «before»
UNDOABLE = {
    AuditAction.DOCUMENT_REGISTERED,
    AuditAction.DOCUMENT_ASSIGNED,
    AuditAction.DOCUMENT_COMPLETED,
    AuditAction.DOCUMENT_APPROVED,
    AuditAction.DOCUMENT_RETURNED,
    AuditAction.DOCUMENT_DEADLINE,
    AuditAction.DOCUMENT_FILED,
    AuditAction.FILING_CHANGED,
}


class DocumentFlow:
    def __init__(self, sessions: sessionmaker[Session]) -> None:
        self.sessions = sessions

    def get(self, document_id: int, actor: Actor) -> Document:
        with transaction(self.sessions) as session:
            return _visible(Documents(session).get(document_id), actor)

    def find(
        self, actor: Actor, wanted: Filter, page: int = 0, per: int | None = None
    ) -> tuple[list[Document], dict[str, int]]:
        """«Реєстр»: one page and the numbers of the tabs; ``per`` None: everything (Excel)."""
        with transaction(self.sessions) as session:
            documents = Documents(session)
            found = documents.find(actor, wanted, limit=per, offset=page * (per or 0))
            return found, documents.counts(actor, wanted)

    def desk(self, actor: Actor) -> list[Document]:
        with transaction(self.sessions) as session:
            return Documents(session).desk(actor)

    def workload(self, actor: Actor, start: date | None, end: date | None) -> list[Load]:
        if actor.role not in (Role.SUPERCHIEF, Role.CHIEF):
            raise ForbiddenError("Навантаження людей бачать начальники.")
        with transaction(self.sessions) as session:
            return Documents(session).workload(actor, start, end)

    def history(self, document_id: int, actor: Actor) -> list[tuple[datetime, str, AuditEvent]]:
        """The card's «Журнал», newest first: (when, who, what)."""
        with transaction(self.sessions) as session:
            _visible(Documents(session).get(document_id), actor)
            return Accounts(session).history(f"document:{document_id}")

    def bell(self, actor: Actor) -> tuple[int, list[Line]]:
        with transaction(self.sessions) as session:
            bell = Bell(session)
            bell.remind(actor.user_id or 0)
            return bell.lines(actor)

    def bell_read(
        self, actor: Actor, line_id: int | None, document_id: int | None, read: bool
    ) -> None:
        with transaction(self.sessions) as session:
            Bell(session).read(actor.user_id or 0, line_id, document_id, read)

    def due(self, actor: Actor, start: date, end: date) -> list[Document]:
        with transaction(self.sessions) as session:
            return Documents(session).due(actor, start, end)

    def report(
        self, actor: Actor, start: date, end: date
    ) -> tuple[Report, list[Document], dict[int, str]]:
        """«Статистика» (stages4-7.md, rules 9–11): the суперначальник's and a начальник's. Also
        the documents counted, and every result's name (a switched-off one still counts)."""
        if actor.role not in (Role.SUPERCHIEF, Role.CHIEF):
            raise ForbiddenError("Статистику бачать начальники.")
        with transaction(self.sessions) as session:
            found = Documents(session).dated(actor, start, end)
            today = Documents(session).today()
            items = Dictionaries(session).items(Kind.RESULT, with_inactive=True)
        return report(found, today), found, {i.id: i.name for i in items}

    def people(self, actor: Actor) -> list[tuple[Person, int]]:
        """Whom one can pick, and to those who give out work — how much each already has."""
        with transaction(self.sessions) as session:
            documents = Documents(session)
            loads = documents.loads() if actor.role in (Role.SUPERCHIEF, Role.CHIEF) else {}
            return [(p, loads.get(p.id, 0)) for p in documents.people()]

    def register(
        self,
        actor: Actor,
        number: str,
        doc_date: date,
        resolution_id: int | None,
        super_deadline: date,
        addressee_ids: list[int],
        urgent: bool = False,
        summary: str = "",
    ) -> Document:
        with transaction(self.sessions) as session:
            documents = Documents(session)
            people = tuple(
                _executor(session, i, "Оберіть людей розпису зі списку.") for i in addressee_ids
            )
            if resolution_id is not None:
                _check_item(session, Kind.RESOLUTION, resolution_id, "резолюцію")
            rules.not_past(super_deadline, documents.today())
            new = rules.register(
                actor, number, doc_date, resolution_id, super_deadline, people, urgent, summary
            )
            if same := documents.same_number(new):
                raise ConflictError(
                    f"№ {same.number} уже є в журналі {same.doc_date.year} року: "
                    f"від {same.doc_date:%d.%m.%Y}"
                )
            document = documents.add(new)
            names = ", ".join(p.name for p in people)
            details = f"№ {document.number}: {names}, строк {super_deadline:%d.%m.%Y}"
            if urgent:
                details += ", терміново"
            Accounts(session).record(
                actor.event(
                    AuditAction.DOCUMENT_REGISTERED,
                    f"document:{document.id}",
                    details,
                    json.dumps({"doc": None}),  # undone: the document goes (rule 13)
                )
            )
            _ring(session, actor, AuditAction.DOCUMENT_REGISTERED, None, document)
            return document

    def create_prepared(
        self, actor: Actor, number: str, doc_date: date, chief_id: int, fields: Fields
    ) -> Document:
        with transaction(self.sessions) as session:
            author = _executor(session, actor.user_id or 0, "Підготовлені створюють співробітники.")
            chief = _executor(session, chief_id, "Оберіть начальника зі списку.")
            _check_fields(session, fields, None)
            document = Documents(session).add(
                rules.create_prepared(actor, author, number, doc_date, chief, fields)
            )
            details = f"{document.number}, начальник {_name(document.chief)}"
            Accounts(session).record(
                actor.event(AuditAction.PREPARED_CREATED, f"document:{document.id}", details)
            )
            return document

    def edit_prepared(
        self, document_id: int, actor: Actor, doc_date: date, chief_id: int, fields: Fields
    ) -> Document:
        def rule(session: Session, before: Document) -> Document:
            chief = _executor(session, chief_id, "Оберіть начальника зі списку.")
            after = rules.edit_prepared(before, actor, doc_date, chief, fields)
            _check_fields(session, after.fields, before.fields)
            return after

        return self._act(document_id, actor, AuditAction.PREPARED_CHANGED, rule, _said_filled)

    def assign(
        self,
        document_id: int,
        actor: Actor,
        executor_id: int,
        dept_deadline: date | None = None,
    ) -> Document:
        return self._act(
            document_id,
            actor,
            AuditAction.DOCUMENT_ASSIGNED,
            lambda session, before: rules.assign(
                before,
                actor,
                _executor(session, executor_id),
                _not_past(session, before, dept_deadline),
            ),
            _said_assigned,
        )

    def reassign(
        self, document_id: int, actor: Actor, executor_id: int, dept_deadline: date | None = None
    ) -> Document:
        return self._act(
            document_id,
            actor,
            AuditAction.DOCUMENT_REASSIGNED,
            lambda session, before: rules.reassign(
                before,
                actor,
                _executor(session, executor_id),
                _not_past(session, before, dept_deadline),
            ),
            lambda before, after: f"{_name(before.executor)} → {_said_assigned(before, after)}",
        )

    def fill(self, document_id: int, actor: Actor, changes: dict[str, Any]) -> Document:
        """``changes``: only the fields this person changed, so that two people filling one
        document do not wipe each other's (redesign.md, rule 4)."""

        def rule(session: Session, before: Document) -> Document:
            after = rules.fill(before, actor, replace(before.fields, **changes))
            _check_fields(session, after.fields, before.fields)
            link = after.fields.prepared_id
            if link not in (None, before.fields.prepared_id):
                prepared = Documents(session).get(link) if link else None
                executor = before.executor
                if (
                    prepared is None
                    or prepared.kind is not DocKind.PREPARED
                    or executor is None
                    or prepared.executor is None
                    or prepared.executor.id != executor.id
                ):
                    raise InputError("Оберіть один зі своїх підготовлених документів.")
            return after

        return self._act(document_id, actor, AuditAction.DOCUMENT_FILLED, rule, _said_filled)

    def mark_urgent(self, document_id: int, actor: Actor, urgent: bool) -> Document:
        return self._act(
            document_id,
            actor,
            AuditAction.DOCUMENT_URGENT,
            lambda _, before: rules.mark_urgent(before, actor, urgent),
            lambda _, after: "терміново" if after.urgent else "не терміново",
        )

    def move_deadline(self, document_id: int, actor: Actor, deadline: date) -> Document:
        return self._act(
            document_id,
            actor,
            AuditAction.DOCUMENT_DEADLINE,
            lambda session, before: rules.move_deadline(
                before, actor, deadline, Documents(session).today()
            ),
            lambda before, after: f"строк {before.due:%d.%m.%Y} → {after.due:%d.%m.%Y}",
        )

    def complete(self, document_id: int, actor: Actor) -> Document:
        return self._act(
            document_id,
            actor,
            AuditAction.DOCUMENT_COMPLETED,
            lambda _, before: rules.complete(before, actor, datetime.now(UTC)),
            lambda _, after: after.state.label,
        )

    def approve(self, document_id: int, actor: Actor) -> Document:
        return self._act(
            document_id,
            actor,
            AuditAction.DOCUMENT_APPROVED,
            lambda _, before: rules.approve(before, actor),
        )

    def send_back(self, document_id: int, actor: Actor, note: str) -> Document:
        return self._act(
            document_id,
            actor,
            AuditAction.DOCUMENT_RETURNED,
            lambda _, before: rules.send_back(before, actor, note),
            lambda _, after: after.note,
        )

    def reopen(self, document_id: int, actor: Actor, reason: str) -> Document:
        return self._act(
            document_id,
            actor,
            AuditAction.DOCUMENT_REOPENED,
            lambda _, before: rules.reopen(before, actor, reason),
            lambda _, after: after.note,
        )

    def _act(
        self,
        document_id: int,
        actor: Actor,
        action: AuditAction,
        rule: Callable[[Session, Document], Document],
        said: Callable[[Document, Document], str] = lambda _, __: "",
    ) -> Document:
        with transaction(self.sessions) as session:
            documents = Documents(session)
            before = _visible(documents.get(document_id, lock=True), actor)
            after = rule(session, before)
            if after == before:  # the same fields sent again: nothing happened
                return before
            after = documents.save(after)
            details = f"№ {after.number}"
            if words := said(before, after):
                details += f": {words}"
            kept = json.dumps({"doc": snapshot(before)}) if action in UNDOABLE else ""
            Accounts(session).record(actor.event(action, f"document:{document_id}", details, kept))
            _ring(session, actor, action, before, after)
        return after


def _visible(document: Document, actor: Actor) -> Document:
    """A document the person may not see does not exist for him."""
    if not rules.sees(document, actor):
        raise NotFoundError(f"document {document.id}")
    return document


def _executor(
    session: Session, user_id: int, missing: str = "Оберіть виконавця зі списку."
) -> Person:
    person = Documents(session).person(user_id)
    if person is None:
        raise InputError(missing)
    return person


def _not_past(session: Session, document: Document, deadline: date | None) -> date | None:
    rules.not_past(deadline, Documents(session).today(), document.super_deadline)
    return deadline


def _ring(
    session: Session, actor: Actor, action: AuditAction, before: Document | None, after: Document
) -> None:
    """Who hears about it (redesign.md, rule 14); never the person who did it."""
    executor = {after.executor.id} if after.executor else set()
    heard: list[tuple[set[int], str]] = []
    if action in (
        AuditAction.DOCUMENT_REGISTERED,
        AuditAction.DOCUMENT_ASSIGNED,
        AuditAction.DOCUMENT_REASSIGNED,
    ):
        if before is None:
            said = f"виконує {_name(after.executor)}" if after.executor else ""
            said = f"Новий документ, {said}" if said else "Новий документ на розпис"
            heard.append(({p.id for p in after.chiefs}, said))
        heard.append((executor, "Вам призначено документ"))
    elif action is AuditAction.DOCUMENT_COMPLETED and after.state is State.REVIEW:
        chiefs = {after.leader.id} if after.leader else {p.id for p in after.chiefs}
        said = f"{_name(after.executor)} виконав документ"
        heard.append((chiefs or Documents(session).superchiefs(), said))
    elif action in (AuditAction.DOCUMENT_RETURNED, AuditAction.DOCUMENT_REOPENED):
        heard.append((executor, f"Повернули: {after.note}"))
    elif action is AuditAction.DOCUMENT_APPROVED:
        heard.append((executor, "Документ перевірено і закрито"))
    elif action is AuditAction.DOCUMENT_URGENT and after.urgent and after.state is not State.CLOSED:
        heard.append((executor or {p.id for p in after.chiefs}, "Виконати в першу чергу"))
    elif action is AuditAction.DOCUMENT_DEADLINE:
        heard.append(
            (executor or {p.id for p in after.chiefs}, f"Новий строк: {after.due:%d.%m.%Y}")
        )
    if before and before.executor and before.executor.id not in executor:
        Bell(session).look_again(before.executor.id)  # the document leaves his screen at once
    for ids, title in heard:
        Bell(session).ring(ids - {actor.user_id or 0}, after.id, action.value, title)


def _check_item(session: Session, kind: Kind, item_id: int, what: str) -> None:
    """The foreign key does not say which довідник the value is from (ADR-0008); a switched-off
    value is not picked again, but stays where it already was."""
    if item_id not in {item.id for item in Dictionaries(session).items(kind)}:
        raise InputError(f"Оберіть {what} зі списку.")


def _check_fields(session: Session, after: Fields, before: Fields | None) -> None:
    for field, kind, what in (
        ("classification_id", Kind.CLASSIFICATION, "гриф"),
        ("result_id", Kind.RESULT, "результат"),
    ):
        chosen = getattr(after, field)
        if chosen is not None and (before is None or chosen != getattr(before, field)):
            _check_item(session, kind, chosen, what)


def _name(person: Person | None) -> str:
    return person.name if person else "—"


def _said_assigned(before: Document, after: Document) -> str:
    words = _name(after.executor)
    if after.dept_deadline and after.dept_deadline != before.dept_deadline:
        words += f", строк відділу {after.dept_deadline:%d.%m.%Y}"
    return words


def _said_filled(before: Document, after: Document) -> str:
    return ", ".join(
        label
        for field, label in FIELDS.items()
        if getattr(before.fields, field) != getattr(after.fields, field)
    )
