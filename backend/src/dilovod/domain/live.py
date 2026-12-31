"""Live updates (ADR-0032): what a change tells the open screens, and who may hear it.

A change goes to the audit log; in the same transaction a small JSON is sent with
``pg_notify``. It is a hint, not data: the screen asks the API again, so the usual
permission checks still decide what the person sees.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

from dilovod.domain.audit import AuditAction, AuditEvent

CHANNEL = "dilovod_events"
ERROR_LOGGED = "error_logged"  # a new line in «Помилки програми» (not an audit action)
NOTIFIED = (
    "notified"  # a new line in one person's bell: only that person hears it (redesign.md, 16)
)
RESYNC = "resync"  # the listener reconnected: events may have been missed, reload everything
SESSION_ENDED = "session_ended"  # to one tab only: its session is over, show the sign-in (1.6.2)

# Nothing on any screen changes: not sent at all.
QUIET = frozenset(
    {
        AuditAction.LOGIN_OK,
        AuditAction.PASSWORD_CHANGED,
        AuditAction.ERRORS_SEEN,
        AuditAction.FAILED_LOGINS_SEEN,
    }
)
# User accounts, failed logins, the error journal, «Пропозиції»: only the admin has screens.
# Documents: who may know one exists is decided per document (domain/documents.py). Until their
# screens come with a check here, nobody else hears about them.
ADMIN_ONLY = frozenset(
    {
        AuditAction.LOGIN_FAILED,
        AuditAction.LOGIN_LOCKED,
        AuditAction.LOGOUT,
        AuditAction.USER_CREATED,
        AuditAction.USER_CHANGED,
        AuditAction.USER_BLOCKED,
        AuditAction.USER_UNBLOCKED,
        AuditAction.SESSION_CLOSED,
        AuditAction.SESSION_IP_CHANGED,
        AuditAction.PROPOSAL_SENT,  # «Пропозиції» (1.7.0): the admin's tab and its number
        AuditAction.PROPOSAL_CHANGED,
        AuditAction.PROFILE_CHANGED,  # 1.8: a name in «Користувачі»
        AuditAction.DOCUMENT_ASSIGNED,
        AuditAction.DOCUMENT_REASSIGNED,
        AuditAction.DOCUMENT_FILLED,
        AuditAction.DOCUMENT_COMPLETED,
        AuditAction.DOCUMENT_APPROVED,
        AuditAction.DOCUMENT_RETURNED,
        AuditAction.DOCUMENT_REOPENED,
        AuditAction.DOCUMENT_REGISTERED,
        AuditAction.PREPARED_CREATED,
        AuditAction.PREPARED_CHANGED,
        AuditAction.CASE_CREATED,
        AuditAction.CASE_CHANGED,
        AuditAction.DOCUMENT_FILED,
        AuditAction.FILING_CHANGED,
        AuditAction.DOCUMENT_UNDONE,
        AuditAction.DOCUMENT_URGENT,
        AuditAction.DOCUMENT_DEADLINE,
        AuditAction.RECONCILE_MARKED,
        ERROR_LOGGED,
    }
)
# After these every open stream checks its own session at once, not at the next heartbeat:
# «Завершити», blocking or a new role must reach the closed tab in a second (1.6.2).
ACCOUNT_CHANGES = frozenset(
    {
        AuditAction.LOGOUT,  # the other tabs of that browser
        AuditAction.SESSION_CLOSED,
        AuditAction.SESSION_IP_CHANGED,  # strict mode (ADR-0036) ends the session
        AuditAction.USER_BLOCKED,
        AuditAction.USER_CHANGED,
    }
)


def is_live(action: str) -> bool:
    return action not in QUIET


def payload(event: AuditEvent) -> str:
    """The JSON sent with pg_notify: small, no document details."""
    data: dict[str, Any] = {
        "action": str(event.action),
        "object": event.object,
        "actor_id": event.user_id,
    }
    return json.dumps(data, separators=(",", ":"))


@dataclass(frozen=True, slots=True)
class Viewer:
    user_id: int
    is_admin: bool


def for_viewer(event: dict[str, Any], viewer: Viewer) -> dict[str, Any] | None:
    """What this person's browser gets, or None when the event is not for him.
    Accounts and the error journal: admins only."""
    if event.get("action") == NOTIFIED:
        return {"action": NOTIFIED} if event.get("user_id") == viewer.user_id else None
    if event.get("action") in ADMIN_ONLY and not viewer.is_admin:
        return None
    return {**event, "own": event.get("actor_id") == viewer.user_id}
