"""«Пропозиції» in the database (1.7.0)."""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from dilovod.domain.proposals import Proposal, ProposalStatus
from dilovod.domain.users import short_name
from dilovod.infrastructure.db.models import ProposalRow
from dilovod.infrastructure.db.session import NotFoundError


class Proposals:
    def __init__(self, session: Session) -> None:
        self.session = session

    def add(self, author_id: int | None, text: str) -> int:
        row = ProposalRow(author_id=author_id, text=text)
        self.session.add(row)
        self.session.flush()
        return row.id

    def all(self) -> list[Proposal]:
        """The newest first."""
        rows = self.session.scalars(
            select(ProposalRow)
            .options(joinedload(ProposalRow.author))
            .order_by(ProposalRow.created_at.desc(), ProposalRow.id.desc())
        )
        return [_proposal(row) for row in rows]

    def set_status(self, proposal_id: int, status: ProposalStatus) -> Proposal:
        row = self.session.get(ProposalRow, proposal_id, with_for_update=True)
        if row is None:
            raise NotFoundError(f"proposal {proposal_id}")
        if row.status is not status:
            row.status = status
            row.status_changed_at = datetime.now(UTC)
        return _proposal(row)

    def new_count(self) -> int:
        return (
            self.session.scalar(
                select(func.count()).where(ProposalRow.status == ProposalStatus.NEW)
            )
            or 0
        )


def _proposal(row: ProposalRow) -> Proposal:
    author = row.author
    name = short_name(author.last_name, author.first_name, author.login) if author else "—"
    return Proposal(row.id, row.text, name, row.created_at, row.status)
