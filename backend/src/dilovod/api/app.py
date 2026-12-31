"""The web application.

Development (from backend/, database from compose.yaml):
    SECURE_COOKIES=false uv run --env-file ../.env \
        uvicorn --factory dilovod.api.app:create_app --reload
Then http://127.0.0.1:8000/docs lists every endpoint.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Annotated

from fastapi import Cookie, FastAPI, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError

from dilovod.api import (
    dictionaries,
    documents,
    errors,
    live,
    observability,
    office,
    profile,
    proposals,
    reports,
    server,
    users,
)
from dilovod.api import sessions as login_sessions
from dilovod.api.deps import COOKIE, AdminActor, CurrentActor, client_of
from dilovod.api.schemas import AuditEntryOut, LoginIn, UserOut
from dilovod.api.settings import Settings
from dilovod.application.audit import AuditLog
from dilovod.application.auth import Auth, LockedError, LoginError
from dilovod.application.cases import CaseBook
from dilovod.application.dictionaries import DictionaryBook
from dilovod.application.documents import DocumentFlow
from dilovod.application.error_journal import ErrorJournal
from dilovod.application.profile import Profile
from dilovod.application.proposals import ProposalBox
from dilovod.application.reconcile import Reconciliation
from dilovod.application.sessions import Sessions
from dilovod.application.undo import Undo
from dilovod.application.users import Users
from dilovod.domain.errors import ConflictError, ForbiddenError, InputError
from dilovod.domain.sessions import LONGEST
from dilovod.infrastructure.db.session import NotFoundError, make_engine, make_sessions
from dilovod.infrastructure.live import Hub, listen
from dilovod.infrastructure.logs import setup_logging
from dilovod.version import VERSION


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    setup_logging(settings.log_dir, settings.log_level)
    engine = make_engine(settings.database_url)
    sessions = make_sessions(engine)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # one LISTEN connection per process feeds every open tab
        listener = asyncio.create_task(listen(settings.database_url, app.state.hub))
        yield
        listener.cancel()
        engine.dispose()

    app = FastAPI(title="dilovod", lifespan=lifespan)
    app.state.sessions = sessions
    app.state.auth = Auth(sessions)
    app.state.users = Users(sessions, app.state.auth)
    app.state.profile = Profile(sessions)
    app.state.login_sessions = Sessions(sessions)
    app.state.journal = ErrorJournal(sessions)
    app.state.audit = AuditLog(sessions)
    app.state.hub = Hub()
    app.state.started_at = datetime.now(UTC)
    app.state.proposals = ProposalBox(sessions)
    app.state.dictionaries = DictionaryBook(sessions)
    app.state.documents = DocumentFlow(sessions)
    app.state.cases = CaseBook(sessions)
    app.state.undo = Undo(sessions)
    app.state.reconciliation = Reconciliation(sessions)
    app.state.settings = settings
    app.state.sessions_factory = sessions
    app.state.started_at = datetime.now(UTC)
    observability.install(app)
    logging.getLogger("dilovod").info(f"dilovod {VERSION} started")
    _errors(app)
    _routes(app)
    app.include_router(users.router)
    app.include_router(errors.router)
    app.include_router(server.router)
    app.include_router(live.router)
    app.include_router(login_sessions.router)
    app.include_router(proposals.router)
    app.include_router(profile.router)
    app.include_router(dictionaries.router)
    app.include_router(documents.router)
    app.include_router(office.router)
    app.include_router(reports.router)
    return app


# --- errors: messages for the person ------------------------------------------------


def _errors(app: FastAPI) -> None:
    def respond(status: int):  # type: ignore[no-untyped-def]
        async def handler(_: Request, exc: Exception) -> JSONResponse:
            # the person's mistake, not ours: one line, no traceback
            logging.getLogger("dilovod.api").info(f"refused ({status}): {exc}")
            return JSONResponse({"detail": str(exc)}, status_code=status)

        return handler

    app.add_exception_handler(LoginError, respond(401))
    app.add_exception_handler(LockedError, respond(429))
    app.add_exception_handler(InputError, respond(400))
    app.add_exception_handler(ForbiddenError, respond(403))

    async def not_found(_: Request, __: Exception) -> JSONResponse:
        return JSONResponse({"detail": "Не знайдено."}, status_code=404)

    app.add_exception_handler(NotFoundError, not_found)

    async def unstorable(_: Request, exc: Exception) -> JSONResponse:
        # a NUL in a text, an id past the column: nothing the program itself ever sends
        logging.getLogger("dilovod.api").info("refused (400): the database cannot hold the value")
        return JSONResponse({"detail": "Такі дані не можна зберегти."}, status_code=400)

    app.add_exception_handler(DataError, unstorable)

    async def conflict(_: Request, exc: Exception) -> JSONResponse:
        # 1.5: someone else changed it meanwhile; who, and whether it is there at all
        logging.getLogger("dilovod.api").info(f"refused (409): {exc}")
        return JSONResponse(
            {
                "detail": str(exc),
                "changed_by": getattr(exc, "changed_by", None),
                "gone": getattr(exc, "gone", False),
            },
            status_code=409,
        )

    app.add_exception_handler(ConflictError, conflict)


# --- endpoints ----------------------------------------------------------------------


def _routes(app: FastAPI) -> None:
    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/api/version")
    def version() -> dict[str, str]:
        """No login: the login page shows it."""
        return {"version": VERSION}

    @app.post("/api/login")
    def login(body: LoginIn, request: Request, response: Response) -> UserOut:
        user, token = request.app.state.auth.login(body.login, body.password, client_of(request))
        response.set_cookie(
            COOKIE,
            token,
            max_age=int(LONGEST.total_seconds()),  # the server ends it sooner (by role)
            httponly=True,
            secure=request.app.state.settings.secure_cookies,
            samesite="strict",
        )
        return UserOut.of(user)

    @app.post("/api/logout", status_code=204)
    def logout(
        actor: CurrentActor,
        request: Request,
        response: Response,
        token: Annotated[str | None, Cookie(alias=COOKIE)] = None,
    ) -> None:
        if token:
            request.app.state.auth.logout(token, actor)
        response.delete_cookie(COOKIE)

    @app.get("/api/me")
    def me(actor: CurrentActor, request: Request) -> UserOut:
        return UserOut.of(request.state.user)

    @app.get("/api/audit")
    def audit(actor: AdminActor, request: Request, days: int = 1) -> list[AuditEntryOut]:
        log: AuditLog = request.app.state.audit
        entries = log.entries(min(max(days, 1), 366))
        people = log.person_names({e.event.login for e in entries})
        return [AuditEntryOut.of(e, people) for e in entries]
