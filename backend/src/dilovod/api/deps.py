"""Who is calling: the signed-in person from the session cookie, and admin-only routes."""

from __future__ import annotations

from typing import Annotated

from fastapi import Cookie, Depends, HTTPException, Request
from starlette.status import HTTP_401_UNAUTHORIZED, HTTP_403_FORBIDDEN

from dilovod.domain.audit import Actor
from dilovod.infrastructure import logs
from dilovod.infrastructure.network import person_ip

COOKIE = "dilovod_session"


def client_of(request: Request) -> Actor:
    """IP of the machine (behind Caddy uvicorn takes it from X-Forwarded-For);
    None when it is only Docker's gateway (``network.person_ip``)."""
    ip = person_ip(request.client.host if request.client else None)
    return Actor("", None, ip, request.headers.get("user-agent", "")[:300])


def current_actor(
    request: Request, token: Annotated[str | None, Cookie(alias=COOKIE)] = None
) -> Actor:
    client = client_of(request)
    user = request.app.state.auth.user(token, client=client) if token else None
    if user is None:
        raise HTTPException(HTTP_401_UNAUTHORIZED, "Потрібно увійти.")
    request.state.user = user
    logs.login.set(user.login)  # log lines written while handling this request say who
    return Actor(user.login, user.id, client.ip, client.user_agent, user.is_admin, user.role)


CurrentActor = Annotated[Actor, Depends(current_actor)]


def admin_actor(actor: CurrentActor) -> Actor:
    if not actor.is_admin:
        raise HTTPException(HTTP_403_FORBIDDEN, "Лише для адміністратора.")
    return actor


AdminActor = Annotated[Actor, Depends(admin_actor)]
