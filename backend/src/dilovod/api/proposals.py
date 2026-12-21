"""«Пропозиції» (1.7.0): anyone sends; the admin lists them and sets a стан."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Request
from pydantic import BaseModel

from dilovod.api.deps import AdminActor, CurrentActor
from dilovod.application.proposals import ProposalBox
from dilovod.domain.proposals import Proposal, ProposalStatus

router = APIRouter(prefix="/api", tags=["proposals"])


class ProposalIn(BaseModel):
    text: str


class StatusIn(BaseModel):
    status: ProposalStatus


class ProposalOut(BaseModel):
    id: int
    text: str
    author: str
    created_at: datetime
    status: str
    status_label: str

    @classmethod
    def of(cls, p: Proposal) -> ProposalOut:
        return cls(
            id=p.id,
            text=p.text,
            author=p.author,
            created_at=p.created_at,
            status=p.status.value,
            status_label=p.status.label,
        )


def _box(request: Request) -> ProposalBox:
    box: ProposalBox = request.app.state.proposals
    return box


@router.post("/proposals", status_code=204)
def send(body: ProposalIn, actor: CurrentActor, request: Request) -> None:
    _box(request).send(body.text, actor)


@router.get("/proposals")
def proposals(actor: AdminActor, request: Request) -> list[ProposalOut]:
    return [ProposalOut.of(p) for p in _box(request).all(actor)]


@router.patch("/proposals/{proposal_id}")
def set_status(
    proposal_id: int, body: StatusIn, actor: AdminActor, request: Request
) -> ProposalOut:
    return ProposalOut.of(_box(request).set_status(proposal_id, body.status, actor))
