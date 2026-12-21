"""«Пропозиції» (1.7.0): anyone sends one; only an admin reads them and sets a стан.

Every action goes to the audit log; nobody is notified (Дмитрий 13.11).
"""

from __future__ import annotations

from sqlalchemy.orm import Session, sessionmaker

from dilovod.domain.audit import Actor, AuditAction
from dilovod.domain.errors import ForbiddenError
from dilovod.domain.proposals import Proposal, ProposalStatus, proposal_text
from dilovod.infrastructure.db.accounts import Accounts
from dilovod.infrastructure.db.proposals import Proposals
from dilovod.infrastructure.db.session import transaction


class ProposalBox:
    def __init__(self, sessions: sessionmaker[Session]) -> None:
        self.sessions = sessions

    def send(self, text: str, actor: Actor) -> int:
        text = proposal_text(text)
        with transaction(self.sessions) as session:
            proposal_id = Proposals(session).add(actor.user_id, text)
            Accounts(session).record(
                actor.event(AuditAction.PROPOSAL_SENT, f"proposal:{proposal_id}", text[:100])
            )
        return proposal_id

    def all(self, actor: Actor) -> list[Proposal]:
        _admin(actor)
        with transaction(self.sessions) as session:
            return Proposals(session).all()

    def set_status(self, proposal_id: int, status: ProposalStatus, actor: Actor) -> Proposal:
        _admin(actor)
        with transaction(self.sessions) as session:
            proposal = Proposals(session).set_status(proposal_id, status)
            Accounts(session).record(
                actor.event(AuditAction.PROPOSAL_CHANGED, f"proposal:{proposal_id}", status.label)
            )
        return proposal

    def new_count(self) -> int:
        with transaction(self.sessions) as session:
            return Proposals(session).new_count()


def _admin(actor: Actor) -> None:
    if not actor.is_admin:
        raise ForbiddenError("Лише для адміністратора.")
