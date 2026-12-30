"""Live updates: which actions are sent, and what each person's browser gets."""

from __future__ import annotations

import json

from dilovod.domain.audit import AuditAction, AuditEvent
from dilovod.domain.live import ADMIN_ONLY, ERROR_LOGGED, Viewer, for_viewer, is_live, payload

ANNA = Viewer(user_id=2, is_admin=False)
ADMIN = Viewer(user_id=1, is_admin=True)


def test_quiet_actions_are_not_sent() -> None:
    assert not is_live(AuditAction.LOGIN_OK)
    assert not is_live(AuditAction.ERRORS_SEEN)
    assert is_live(AuditAction.USER_CREATED)


def test_payload_is_small_and_has_no_details() -> None:
    event = AuditEvent(
        AuditAction.USER_CREATED, "admin", object="user:5", details="secret", user_id=1
    )
    assert json.loads(payload(event)) == {
        "action": "user_created",
        "object": "user:5",
        "actor_id": 1,
    }


def test_admin_only_events_never_reach_others() -> None:
    documents = [a for a in AuditAction if a.startswith("document_")]
    assert documents  # who may know a document exists is not for this feed to tell
    for action in (AuditAction.USER_BLOCKED, ERROR_LOGGED, *documents):
        assert action in ADMIN_ONLY
        event = {"action": str(action), "object": "", "actor_id": 1}
        assert for_viewer(event, ANNA) is None
        assert for_viewer(event, ADMIN) == {**event, "own": True}


def test_own_marks_the_persons_own_change() -> None:
    event = {"action": "user_created", "object": "user:5", "actor_id": 2}
    assert for_viewer(event, ADMIN) == {**event, "own": False}
