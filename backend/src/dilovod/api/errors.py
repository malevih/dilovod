"""Admin: the error journal, what needs attention, «Переглянуто»."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Request
from pydantic import BaseModel

from dilovod.api.deps import AdminActor
from dilovod.application.audit import AuditLog
from dilovod.application.error_journal import ErrorJournal
from dilovod.application.proposals import ProposalBox
from dilovod.domain.error_events import ErrorSummary

router = APIRouter(prefix="/api", tags=["errors"])

KIND_LABELS = {"api": "Сервер", "browser": "Браузер"}


class ErrorOut(BaseModel):
    id: int
    kind: str
    kind_label: str
    message: str
    detail: str
    path: str
    login: str
    name: str  # «Коваленко О.»; the login when there is no name (1.6.0)
    request_id: str
    first_at: datetime
    last_at: datetime
    count: int
    seen: bool

    @classmethod
    def of(cls, e: ErrorSummary, people: dict[str, str] | None = None) -> ErrorOut:
        return cls(
            id=e.id,
            kind=e.kind.value,
            kind_label=KIND_LABELS[e.kind.value],
            message=e.message,
            detail=e.detail,
            path=e.path,
            login=e.login,
            name=(people or {}).get(e.login, e.login),
            request_id=e.request_id,
            first_at=e.first_at,
            last_at=e.last_at,
            count=e.count,
            seen=e.seen,
        )


class AttentionOut(BaseModel):
    errors: int
    failed_logins: int
    failed_logins_since: datetime | None  # the oldest unseen: the audit page shows down to it
    proposals: int = 0  # «Пропозиції» with the стан «Нова» (1.7.0)


def _journal(request: Request) -> ErrorJournal:
    journal: ErrorJournal = request.app.state.journal
    return journal


@router.get("/errors")
def errors(actor: AdminActor, request: Request) -> list[ErrorOut]:
    latest = _journal(request).latest()
    log: AuditLog = request.app.state.audit
    people = log.person_names({e.login for e in latest})
    return [ErrorOut.of(e, people) for e in latest]


@router.post("/errors/seen", status_code=204)
def errors_seen(actor: AdminActor, request: Request) -> None:
    _journal(request).errors_seen(actor)


@router.get("/attention")
def attention(actor: AdminActor, request: Request) -> AttentionOut:
    """Badges in the menu: new errors, failed logins nobody has looked at, new proposals."""
    a = _journal(request).attention()
    box: ProposalBox = request.app.state.proposals
    return AttentionOut(
        errors=a.errors,
        failed_logins=a.failed_logins,
        failed_logins_since=a.failed_logins_since,
        proposals=box.new_count(),
    )


@router.post("/audit/failed-logins/seen", status_code=204)
def failed_logins_seen(actor: AdminActor, request: Request) -> None:
    _journal(request).failed_logins_seen(actor)
