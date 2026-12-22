"""«Активні сеанси» (1.6.2, ADR-0034): one's own for everyone, anybody's for the admin."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Cookie, Request
from pydantic import BaseModel

from dilovod.api.deps import COOKIE, AdminActor, CurrentActor
from dilovod.application.sessions import Sessions
from dilovod.infrastructure.db.accounts import LoginSession

router = APIRouter(prefix="/api", tags=["sessions"])
Token = Annotated[str | None, Cookie(alias=COOKIE)]


class SessionOut(BaseModel):
    id: int
    started_at: datetime
    last_seen_at: datetime
    device: str  # «Edge · Windows»
    ip: str | None
    current: bool  # «це ви»
    ip_changed: bool  # 1.6.4: a request came from another address (⚠, ADR-0036)
    other_ip: str | None  # the last such address; None = «—»

    @classmethod
    def of(cls, s: LoginSession) -> SessionOut:
        return cls(
            id=s.id,
            started_at=s.started_at,
            last_seen_at=s.last_seen_at,
            device=s.device,
            ip=s.ip,
            current=s.current,
            ip_changed=s.ip_changed,
            other_ip=s.other_ip,
        )


class ClosedOut(BaseModel):
    closed: int


def _sessions(request: Request) -> Sessions:
    sessions: Sessions = request.app.state.login_sessions
    return sessions


def _me(actor: CurrentActor) -> int:
    assert actor.user_id is not None  # noqa: S101 (a signed-in person)
    return actor.user_id


@router.get("/sessions")
def my_sessions(actor: CurrentActor, request: Request, token: Token = None) -> list[SessionOut]:
    return [SessionOut.of(s) for s in _sessions(request).of(_me(actor), actor, token)]


@router.delete("/sessions/{session_id}", status_code=204)
def close_mine(session_id: int, actor: CurrentActor, request: Request) -> None:
    _sessions(request).close(_me(actor), session_id, actor)


@router.post("/sessions/close-others")
def close_others(actor: CurrentActor, request: Request, token: Token = None) -> ClosedOut:
    return ClosedOut(closed=_sessions(request).close_others(actor, token or ""))


@router.get("/users/{user_id}/sessions")
def sessions_of(
    user_id: int, actor: AdminActor, request: Request, token: Token = None
) -> list[SessionOut]:
    return [SessionOut.of(s) for s in _sessions(request).of(user_id, actor, token)]


@router.delete("/users/{user_id}/sessions/{session_id}", status_code=204)
def close_of(user_id: int, session_id: int, actor: AdminActor, request: Request) -> None:
    _sessions(request).close(user_id, session_id, actor)


@router.post("/users/{user_id}/sessions/close-all")
def close_all(user_id: int, actor: AdminActor, request: Request) -> ClosedOut:
    return ClosedOut(closed=_sessions(request).close_all(user_id, actor))
