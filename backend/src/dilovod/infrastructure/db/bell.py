"""The bell (docs/contracts/redesign.md, rules 14–16): one person's lines, kept until read."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import case, delete, func, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from dilovod.domain import live
from dilovod.domain.audit import Actor
from dilovod.infrastructure.db.documents import TABS, Documents, seen_by
from dilovod.infrastructure.db.models import DocumentRow, NotificationRow
from dilovod.infrastructure.db.notifications import send

SHOWN = 50  # the newest; the number on the bell counts them all
_URGENT = TABS["open"] & DocumentRow.urgent  # as it is now: an unmarked or closed one is ordinary
_LEVEL = case(
    (_URGENT, "urgent"), ((NotificationRow.kind == "overdue") & TABS["late"], "late"), else_=""
)


@dataclass(frozen=True, slots=True)
class Line:
    id: int
    document_id: int
    title: str
    number: str
    summary: str
    at: datetime
    read: bool
    level: str  # «urgent», «late» (both red) or ""


class Bell:
    def __init__(self, session: Session) -> None:
        self.session = session

    def ring(self, user_ids: set[int], document_id: int, kind: str, title: str) -> None:
        """In the transaction of the change: a rolled-back one tells nobody."""
        for user_id in sorted(user_ids):
            self.session.add(
                NotificationRow(
                    user_id=user_id, document_id=document_id, kind=kind, title=title[:200]
                )
            )
            self.look_again(user_id)
        self.session.flush()

    def look_again(self, user_id: int) -> None:
        """No line: his lists and his bell are asked for anew."""
        send(self.session, json.dumps({"action": live.NOTIFIED, "user_id": user_id}))

    def take_back(self, document_id: int, kind: str, seconds_ago: float) -> None:
        """«Скасувати»: the lines of the undone action go, the earlier ones of its kind stay."""
        since = func.now() - text("make_interval(secs => :s)").bindparams(s=seconds_ago + 1)
        gone = self.session.scalars(
            delete(NotificationRow)
            .where(
                NotificationRow.document_id == document_id,
                NotificationRow.kind == kind,
                NotificationRow.at >= since,
            )
            .returning(NotificationRow.user_id)
        )
        for user_id in set(gone):
            self.look_again(user_id)

    def remind(self, user_id: int) -> None:
        """«Строк завтра», «Прострочено»: written when the person looks, once per deadline —
        there is no clock in the program that would do it at night."""
        for document_id, _, due, late in Documents(self.session).reminders(user_id):
            self.session.execute(
                insert(NotificationRow)
                .values(
                    user_id=user_id,
                    document_id=document_id,
                    kind="overdue" if late else "tomorrow",
                    title=f"Прострочено, строк був {due:%d.%m}" if late else "Строк завтра",
                    due=due,
                )
                .on_conflict_do_nothing(constraint="uq_notifications_due")
            )

    def lines(self, actor: Actor) -> tuple[int, list[Line]]:
        """Only about documents he still sees (rule 2): a line shows the current зміст. Nothing is
        deleted: with the document given back to him the lines are his again."""
        his = (NotificationRow.user_id == actor.user_id) & seen_by(actor)
        unread = self.session.scalar(
            select(func.count())
            .select_from(NotificationRow)
            .join(DocumentRow, DocumentRow.id == NotificationRow.document_id)
            .where(his, NotificationRow.read_at.is_(None))
        )
        rows = self.session.execute(
            select(NotificationRow, DocumentRow.number, DocumentRow.summary, _LEVEL)
            .join(DocumentRow, DocumentRow.id == NotificationRow.document_id)
            .where(his)
            .order_by(NotificationRow.read_at.is_(None).desc(), NotificationRow.id.desc())
            .limit(SHOWN)
        )
        return unread or 0, [
            Line(n.id, n.document_id, n.title, number, summary, n.at, n.read_at is not None, level)
            for n, number, summary, level in rows
        ]

    def read(self, user_id: int, line_id: int | None, document_id: int | None, read: bool) -> None:
        """One line (back to unread too), all about one document (it was opened), or all but the
        urgent ones: those go only when their document is opened."""
        stmt = update(NotificationRow).where(
            NotificationRow.user_id == user_id, NotificationRow.read_at.is_(None) == read
        )
        if line_id is not None:
            stmt = stmt.where(NotificationRow.id == line_id)
        elif document_id is not None:
            stmt = stmt.where(NotificationRow.document_id == document_id)
        else:
            stmt = stmt.where(
                NotificationRow.document_id.not_in(select(DocumentRow.id).where(_URGENT))
            )
        changed = self.session.scalars(
            stmt.values(read_at=func.now() if read else None).returning(NotificationRow.id)
        ).all()
        if changed:
            self.look_again(user_id)  # his other screens
