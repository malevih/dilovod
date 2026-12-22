"""Live updates (Server-Sent Events)."""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import AsyncIterator
from functools import partial
from typing import Annotated

from fastapi import APIRouter, Cookie, HTTPException, Request
from fastapi.responses import StreamingResponse
from starlette.concurrency import run_in_threadpool
from starlette.status import HTTP_401_UNAUTHORIZED

from dilovod.api.deps import COOKIE, client_of
from dilovod.domain.live import ACCOUNT_CHANGES, SESSION_ENDED, Viewer, for_viewer
from dilovod.infrastructure.db.accounts import User
from dilovod.infrastructure.live import Hub

router = APIRouter(prefix="/api", tags=["live"])
log = logging.getLogger("dilovod.live")
HEARTBEAT = 25.0  # seconds: a comment keeps proxies from closing a quiet stream
RETRY_MS = 3000  # the browser waits this long before it reconnects
ENDED = f"data: {json.dumps({'action': SESSION_ENDED})}\n\n"


def _viewer(user: User) -> Viewer:
    return Viewer(user.id, user.is_admin)


async def _user(request: Request, token: str | None) -> User | None:
    """The session check in a thread (the database is sync); never marks the session used."""
    if not token:
        return None
    user: User | None = await run_in_threadpool(
        partial(request.app.state.auth.user, token, touch=False, client=client_of(request))
    )
    return user


@router.get("/events")
async def events(
    request: Request, token: Annotated[str | None, Cookie(alias=COOKIE)] = None
) -> StreamingResponse:
    """One stream per tab. Each event: ``data: {action, object, actor_id, own}``."""
    user = await _user(request, token)
    if user is None:
        raise HTTPException(HTTP_401_UNAUTHORIZED, "Потрібно увійти.")
    hub: Hub = request.app.state.hub

    async def stream() -> AsyncIterator[str]:
        nonlocal user
        subscriber = hub.subscribe(user.id if user else None)
        log.info(f"live: stream opened for {user.login if user else '?'}")
        try:
            yield f"retry: {RETRY_MS}\n: hello\n\n"
            while user is not None:
                try:
                    event = await asyncio.wait_for(subscriber.queue.get(), HEARTBEAT)
                except TimeoutError:
                    if subscriber.dropped:
                        return
                    # the session may have ended (idle, lifetime) or the role changed meanwhile
                    user = await _user(request, token)
                    if user is None:
                        yield ENDED  # the tab shows the sign-in now, not at the next click
                        return
                    yield ": ping\n\n"
                    continue
                if subscriber.dropped:
                    return  # too far behind: the browser reconnects and reloads
                if event.get("action") in ACCOUNT_CHANGES:
                    user = await _user(request, token)
                    if user is None:
                        yield ENDED
                        return
                out = for_viewer(event, _viewer(user))
                if out is not None:
                    yield f"data: {json.dumps(out, ensure_ascii=False)}\n\n"
        finally:
            hub.unsubscribe(subscriber)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
