"""What people do with a document (docs/contracts/two-chiefs.md). One action is one transaction:
lock the row, apply the rule, save, write to the audit log."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, date, datetime

from sqlalchemy.orm import Session, sessionmaker

from dilovod.domain import documents as rules
from dilovod.domain.audit import Actor, AuditAction
from dilovod.domain.dictionaries import Kind
from dilovod.domain.documents import Document, Person
from dilovod.domain.errors import InputError
from dilovod.infrastructure.db.accounts import Accounts
from dilovod.infrastructure.db.dictionaries import Dictionaries
from dilovod.infrastructure.db.documents import Documents
from dilovod.infrastructure.db.session import NotFoundError, transaction

FIELDS = {
    "classification_id": "гриф",
    "summary": "стислий зміст",
    "copy_number": "№ примірника",
    "sheets": "аркуші",
}


class DocumentFlow:
    def __init__(self, sessions: sessionmaker[Session]) -> None:
        self.sessions = sessions

    def get(self, document_id: int, actor: Actor) -> Document:
        with transaction(self.sessions) as session:
            return _visible(Documents(session).get(document_id), actor)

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

    def reassign(self, document_id: int, actor: Actor, executor_id: int) -> Document:
        return self._act(
            document_id,
            actor,
            AuditAction.DOCUMENT_REASSIGNED,
            lambda session, before: rules.reassign(before, actor, _executor(session, executor_id)),
            lambda before, after: f"{_name(before.executor)} → {_name(after.executor)}",
        )

    def fill(
        self,
        document_id: int,
        actor: Actor,
        *,
        classification_id: int | None = None,
        summary: str | None = None,
        copy_number: str | None = None,
        sheets: int | None = None,
    ) -> Document:
        def rule(session: Session, before: Document) -> Document:
            after = rules.fill(
                before,
                actor,
                classification_id=classification_id,
                summary=summary,
                copy_number=copy_number,
                sheets=sheets,
            )
            if after.classification_id != before.classification_id:
                _check_classification(session, after.classification_id)
            return after

        return self._act(document_id, actor, AuditAction.DOCUMENT_FILLED, rule, _said_filled)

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
            Accounts(session).record(actor.event(action, f"document:{document_id}", details))
        return after


def _visible(document: Document, actor: Actor) -> Document:
    """A document the person may not see does not exist for him."""
    if not rules.sees(document, actor):
        raise NotFoundError(f"document {document.id}")
    return document


def _executor(session: Session, user_id: int) -> Person:
    person = Documents(session).person(user_id)
    if person is None:
        raise InputError("Оберіть виконавця зі списку.")
    return person


def _check_classification(session: Session, item_id: int | None) -> None:
    """The foreign key does not say which довідник the value is from (ADR-0008)."""
    items = Dictionaries(session).items(Kind.CLASSIFICATION)
    if item_id not in {item.id for item in items}:
        raise InputError("Оберіть гриф зі списку.")


def _name(person: Person | None) -> str:
    return person.name if person else "—"


def _said_assigned(_: Document, after: Document) -> str:
    words = _name(after.executor)
    if after.dept_deadline:
        words += f", строк відділу {after.dept_deadline:%d.%m.%Y}"
    return words


def _said_filled(before: Document, after: Document) -> str:
    return ", ".join(
        label for field, label in FIELDS.items() if getattr(before, field) != getattr(after, field)
    )
