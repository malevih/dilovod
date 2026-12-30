"""«Звірка» (docs/contracts/stages4-7.md, rules 13–16): where every document is, and whether it was
found there. Not an act: a list the відповідальний goes through."""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.orm import Session, sessionmaker

from dilovod.domain.audit import Actor, AuditAction
from dilovod.domain.cases import Case, Filing
from dilovod.domain.documents import Document
from dilovod.domain.errors import ForbiddenError, InputError
from dilovod.infrastructure.db.accounts import Accounts
from dilovod.infrastructure.db.cases import Cases
from dilovod.infrastructure.db.documents import Documents
from dilovod.infrastructure.db.reconcile import Mark, Marks
from dilovod.infrastructure.db.session import NotFoundError, transaction

MAX_COMMENT = 500
NO_RIGHT = "Звірку робить той, кому її доручив адміністратор."


@dataclass(frozen=True, slots=True)
class Row:
    document: Document
    filed: tuple[Filing, Case] | None
    mark: Mark | None


class Reconciliation:
    def __init__(self, sessions: sessionmaker[Session]) -> None:
        self.sessions = sessions

    def rows(self, actor: Actor) -> list[Row]:
        with transaction(self.sessions) as session:
            found = _scope(session, actor)
            ids = [d.id for d in found]
            filed = Cases(session).filings_of(ids)
            marks = Marks(session).of(ids)
            return [Row(d, filed.get(d.id), marks.get(d.id)) for d in found]

    def mark(self, actor: Actor, document_id: int, found: bool, comment: str) -> Mark:
        comment = comment.strip()
        if len(comment) > MAX_COMMENT:
            raise InputError(f"Коментар: до {MAX_COMMENT} символів.")
        with transaction(self.sessions) as session:
            # shortcut: reads the whole scope to check one document; a SQL check past ~20k documents
            document = next((d for d in _scope(session, actor) if d.id == document_id), None)
            if document is None:
                raise NotFoundError(f"document {document_id}")
            mark = Marks(session).put(document_id, found, comment, actor.user_id or 0)
            said = "є" if found else "не знайдено"
            if comment:
                said += f" ({comment})"
            Accounts(session).record(
                actor.event(
                    AuditAction.RECONCILE_MARKED,
                    f"document:{document_id}",
                    f"№ {document.number}: {said}",
                )
            )
            return mark


def _scope(session: Session, actor: Actor) -> list[Document]:
    everything, chief_id = Marks(session).right(actor.user_id or 0)
    if not everything and chief_id is None:
        raise ForbiddenError(NO_RIGHT)
    return Documents(session).department(None if everything else chief_id)
