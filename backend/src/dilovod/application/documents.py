"""What people do with a document (docs/contracts/two-chiefs.md, prepared-and-cases.md). One action
is one transaction: lock the row, apply the rule, save, write to the audit log."""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import UTC, date, datetime

from sqlalchemy.orm import Session, sessionmaker

from dilovod.domain import documents as rules
from dilovod.domain.audit import Actor, AuditAction, Role
from dilovod.domain.dictionaries import Kind
from dilovod.domain.documents import DocKind, Document, Fields, Person
from dilovod.domain.errors import ForbiddenError, InputError
from dilovod.domain.stats import Report, report
from dilovod.infrastructure.db.accounts import Accounts
from dilovod.infrastructure.db.dictionaries import Dictionaries
from dilovod.infrastructure.db.documents import Documents, snapshot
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
    AuditAction.DOCUMENT_FILED,
    AuditAction.FILING_CHANGED,
}


class DocumentFlow:
    def __init__(self, sessions: sessionmaker[Session]) -> None:
        self.sessions = sessions

    def get(self, document_id: int, actor: Actor) -> Document:
        with transaction(self.sessions) as session:
            return _visible(Documents(session).get(document_id), actor)

    def visible(self, actor: Actor, *, mine: bool = False, query: str = "") -> list[Document]:
        with transaction(self.sessions) as session:
            return Documents(session).visible(actor, mine=mine, query=query)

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
            items = Dictionaries(session).items(Kind.RESULT, with_inactive=True)
        return report(found, date.today()), found, {i.id: i.name for i in items}

    def people(self) -> list[Person]:
        with transaction(self.sessions) as session:
            return Documents(session).people()

    def register(
        self,
        actor: Actor,
        number: str,
        doc_date: date,
        resolution_id: int | None,
        super_deadline: date,
        addressee_ids: list[int],
        urgent: bool = False,
    ) -> Document:
        with transaction(self.sessions) as session:
            documents = Documents(session)
            people = tuple(
                _executor(session, i, "Оберіть людей розпису зі списку.") for i in addressee_ids
            )
            if resolution_id is not None:
                _check_item(session, Kind.RESOLUTION, resolution_id, "резолюцію")
            document = documents.add(
                rules.register(
                    actor, number, doc_date, resolution_id, super_deadline, people, urgent
                )
            )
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
        self, document_id: int, actor: Actor, executor_id: int, dept_deadline: date | None = None
    ) -> Document:
        return self._act(
            document_id,
            actor,
            AuditAction.DOCUMENT_ASSIGNED,
            lambda session, before: rules.assign(
                before, actor, _executor(session, executor_id), dept_deadline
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
                before, actor, _executor(session, executor_id), dept_deadline
            ),
            lambda before, after: f"{_name(before.executor)} → {_said_assigned(before, after)}",
        )

    def fill(self, document_id: int, actor: Actor, fields: Fields) -> Document:
        def rule(session: Session, before: Document) -> Document:
            after = rules.fill(before, actor, fields)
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
            documents.save(after)
            details = f"№ {after.number}"
            if words := said(before, after):
                details += f": {words}"
            kept = json.dumps({"doc": snapshot(before)}) if action in UNDOABLE else ""
            Accounts(session).record(actor.event(action, f"document:{document_id}", details, kept))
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
