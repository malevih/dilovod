"""«Скасувати» (docs/contracts/stage2-roles.md, rules 9–13): the last action on a document, put
back to the state its journal entry kept — only one's own, only for a minute, only if nobody
touched the document since. The journal itself is never changed: the undo is one more entry."""

from __future__ import annotations

import json

from sqlalchemy.orm import Session, sessionmaker

from dilovod.application.documents import UNDOABLE, _visible
from dilovod.domain.audit import Actor, AuditAction
from dilovod.domain.documents import Document
from dilovod.domain.errors import InputError
from dilovod.infrastructure.db.accounts import Accounts
from dilovod.infrastructure.db.bell import Bell
from dilovod.infrastructure.db.cases import Cases, filing_from
from dilovod.infrastructure.db.documents import Documents
from dilovod.infrastructure.db.session import transaction

WINDOW_SECONDS = 60  # the toast lives 10 s; the rest is for a slow network (rule 11)
TOO_LATE = "Уже не можна скасувати: документ змінили після вас."

LABELS = {
    AuditAction.DOCUMENT_REGISTERED: "зареєстрував",
    AuditAction.DOCUMENT_ASSIGNED: "призначив виконавця",
    AuditAction.DOCUMENT_COMPLETED: "позначив «Виконано»",
    AuditAction.DOCUMENT_APPROVED: "закрив",
    AuditAction.DOCUMENT_RETURNED: "повернув на доопрацювання",
    AuditAction.DOCUMENT_DEADLINE: "змінив строк",
    AuditAction.DOCUMENT_FILED: "долучив до справи",
    AuditAction.FILING_CHANGED: "дописав том і аркуші",
}


class Undo:
    def __init__(self, sessions: sessionmaker[Session]) -> None:
        self.sessions = sessions

    def last(self, document_id: int, actor: Actor, action: AuditAction) -> Document | None:
        """Undoes ``action`` if it is still the last thing done to the document. None: the
        undone action was the registration, and the document is gone."""
        with transaction(self.sessions) as session:
            documents, accounts = Documents(session), Accounts(session)
            document = _visible(documents.get(document_id, lock=True), actor)
            last = accounts.last_change(f"document:{document_id}")
            if (
                last is None
                or last.action is not action
                or action not in UNDOABLE
                or last.user_id != actor.user_id
                or last.seconds_ago > WINDOW_SECONDS
                or not last.before
            ):
                raise InputError(TOO_LATE)
            Bell(session).take_back(document_id, action.value, last.seconds_ago)
            kept = json.loads(last.before)
            gone = "doc" in kept and kept["doc"] is None
            if gone:
                documents.delete(document_id)
            elif "doc" in kept:
                documents.restore(document_id, kept["doc"])
            if "filing" in kept:
                cases = Cases(session)
                if kept["filing"] is None:
                    cases.unfile(document_id)
                else:
                    cases.put(filing_from(document_id, kept["filing"]))
                if started := kept.get("case_started"):
                    cases.drop_if_empty(started)
            accounts.record(
                actor.event(
                    AuditAction.DOCUMENT_UNDONE,
                    f"document:{document_id}",
                    f"№ {document.number}: скасував — {LABELS[action]}",
                )
            )
            return None if gone else documents.get(document_id)
