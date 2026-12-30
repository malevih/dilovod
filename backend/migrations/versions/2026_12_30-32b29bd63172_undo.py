"""undo: the state before an action, for «Скасувати» (docs/contracts/stage2-roles.md)

Revision ID: 32b29bd63172
Revises: fbe269a4763e
Create Date: 2026-12-30 19:19:54.569083

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "32b29bd63172"
down_revision: str | Sequence[str] | None = "fbe269a4763e"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# audit_log.action as of the previous migration; the CHECK lists every allowed value
ACTIONS = [
    "login_ok",
    "login_failed",
    "login_locked",
    "logout",
    "user_created",
    "password_changed",
    "user_blocked",
    "user_unblocked",
    "errors_seen",
    "failed_logins_seen",
    "user_changed",
    "session_closed",
    "session_ip_changed",
    "proposal_sent",
    "proposal_changed",
    "profile_changed",
    "dictionary_added",
    "dictionary_changed",
    "document_assigned",
    "document_reassigned",
    "document_filled",
    "document_completed",
    "document_approved",
    "document_returned",
    "document_reopened",
    "document_registered",
    "prepared_created",
    "prepared_changed",
    "case_created",
    "case_changed",
    "document_filed",
    "filing_changed",
]
NEW_ACTIONS = ["document_undone"]


def upgrade() -> None:
    op.add_column("audit_log", sa.Column("before", sa.Text(), server_default="", nullable=False))
    op.drop_constraint("action", "audit_log", type_="check")
    listed = ", ".join(f"'{v}'" for v in ACTIONS + NEW_ACTIONS)
    op.create_check_constraint("action", "audit_log", f"action IN ({listed})")


def downgrade() -> None:
    # the CHECK keeps the new action: the audit log is never rewritten, not even here
    op.drop_column("audit_log", "before")
