"""Every request leaves one log line; an unexpected error leaves its traceback and a code.

The person sees «Внутрішня помилка. Код: 3f9c2a1b» instead of a bare 500, and the
developer finds that code in the log together with who, where and the traceback.
"""

from __future__ import annotations

import logging
import time
import traceback
import uuid
from collections.abc import Awaitable, Callable
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from dilovod.api.deps import COOKIE
from dilovod.application.error_journal import ErrorJournal
from dilovod.domain.error_events import ErrorEvent, ErrorKind
from dilovod.infrastructure import logs

log = logging.getLogger("dilovod.api")
browser_log = logging.getLogger("dilovod.browser")
QUIET = {"/api/health"}  # the container's health check every few seconds


def install(app: FastAPI) -> None:
    @app.middleware("http")
    async def log_requests(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        rid = uuid.uuid4().hex[:8]
        logs.request_id.set(rid)
        logs.login.set("-")
        started = time.perf_counter()
        try:
            response = await call_next(request)
        except Exception as exc:
            _who(request)
            log.exception(
                "unhandled error",
                extra=logs.fields(method=request.method, path=request.url.path, status=500),
            )
            _journal(request).record(
                ErrorEvent(
                    ErrorKind.API,
                    f"{type(exc).__name__}: {exc}",
                    detail=traceback.format_exc(),
                    path=f"{request.method} {request.url.path}",
                    login=logs.login.get(),
                    request_id=rid,
                    where=f"{type(exc).__name__} {_last_frame(exc)}",
                )
            )
            response = JSONResponse(
                {"detail": f"Внутрішня помилка. Повідомте розробнику код: {rid}"},
                status_code=500,
            )
        _who(request)
        response.headers["X-Request-ID"] = rid
        if request.url.path not in QUIET:
            level = logging.WARNING if response.status_code >= 500 else logging.INFO
            log.log(
                level,
                f"{request.method} {request.url.path} {response.status_code}",
                extra=logs.fields(
                    method=request.method,
                    path=request.url.path,
                    status=response.status_code,
                    ms=round((time.perf_counter() - started) * 1000),
                    ip=request.client.host if request.client else None,
                ),
            )
        return response

    @app.post("/api/client-errors", status_code=204)
    def client_error(body: ClientError, request: Request) -> None:
        """A JavaScript error in someone's browser, so it does not vanish unseen."""
        agent = request.headers.get("user-agent", "")[:200]
        browser_log.error(
            body.message, extra=logs.fields(page=body.page, stack=body.stack, agent=agent)
        )
        first_line = next((line.strip() for line in body.stack.splitlines()[1:2]), "")
        _journal(request).record(
            ErrorEvent(
                ErrorKind.BROWSER,
                body.message,
                detail=f"{body.stack}\n\n{agent}",
                path=body.page,
                login=_login_of(request),
                where=f"{body.message} {first_line}",
            )
        )


class ClientError(BaseModel):
    message: str = Field(max_length=500)
    stack: str = Field(default="", max_length=4000)
    page: str = Field(default="", max_length=300)


def _journal(request: Request) -> ErrorJournal:
    journal: ErrorJournal = request.app.state.journal
    return journal


def _last_frame(exc: BaseException) -> str:
    """Where in our code it broke: «scenarios.py:223»; the same place = the same error."""
    frames = traceback.extract_tb(exc.__traceback__)
    ours = [f for f in frames if "dilovod" in f.filename] or frames
    return f"{Path(ours[-1].filename).name}:{ours[-1].lineno}" if ours else ""


def _login_of(request: Request) -> str:
    """The signed-in person, if the browser still has a session (no login needed here)."""
    token = request.cookies.get(COOKIE)
    user = request.app.state.auth.user(token) if token else None
    return user.login if user else ""


def _who(request: Request) -> None:
    user = getattr(request.state, "user", None)
    if user is not None:
        logs.login.set(user.login)
