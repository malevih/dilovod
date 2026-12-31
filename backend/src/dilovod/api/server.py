"""The state of the server for «Помилки» (admin, read only; docs/contracts/first-trial.md, rule 8).

The API runs in Docker and sees neither the folder with the copies nor the disk: the panel
overwrites a small ``status.json`` in a folder the API reads (``STATUS_FILE``)."""

from __future__ import annotations

import json
import logging
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Request
from pydantic import BaseModel, ValidationError
from sqlalchemy import text

from dilovod.api.deps import AdminActor
from dilovod.version import VERSION

router = APIRouter(prefix="/api", tags=["server"])
log = logging.getLogger("dilovod")


class PanelStatus(BaseModel):
    """What the panel writes (deploy/start.ps1, Write-Status)."""

    updated_at: datetime
    last_backup_at: datetime | None = None
    backups: int = 0
    disk: str = ""
    disk_free_bytes: int | None = None


class ServerOut(BaseModel):
    version: str
    started_at: datetime
    database_bytes: int
    panel: PanelStatus | None  # None: the panel has not written it, or it is unreadable


def read_status(path: Path | None) -> PanelStatus | None:
    if path is None or not path.is_file():
        return None
    try:
        return PanelStatus.model_validate(json.loads(path.read_text(encoding="utf-8-sig")))
    except (OSError, ValueError, ValidationError):
        log.warning(f"server: {path} is not a readable status.json", exc_info=True)
        return None


@router.get("/server")
def server(actor: AdminActor, request: Request) -> ServerOut:
    with request.app.state.sessions_factory() as session:
        size = session.scalar(text("SELECT pg_database_size(current_database())"))
    return ServerOut(
        version=VERSION,
        started_at=request.app.state.started_at,
        database_bytes=size,
        panel=read_status(request.app.state.settings.status_file),
    )
