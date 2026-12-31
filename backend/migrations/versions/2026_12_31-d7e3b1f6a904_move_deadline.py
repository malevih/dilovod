"""«Змінено строк» in the audit log (docs/contracts/first-trial.md, rule 1)

Revision ID: d7e3b1f6a904
Revises: c41f0a7d2b68
Create Date: 2026-12-31

"""

from collections.abc import Sequence

from alembic import op

revision: str = "d7e3b1f6a904"
down_revision: str | Sequence[str] | None = "c41f0a7d2b68"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# audit_log.action: the CHECK lists every allowed value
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
    "document_undone",
    "document_urgent",
    "reconcile_marked",
    "document_deadline",
]


def upgrade() -> None:
    op.drop_constraint("action", "audit_log", type_="check")
    listed = ", ".join(f"'{v}'" for v in ACTIONS)
    op.create_check_constraint("action", "audit_log", f"action IN ({listed})")


def downgrade() -> None:
    """The CHECK keeps the new action: the audit log is never rewritten, not even here."""
