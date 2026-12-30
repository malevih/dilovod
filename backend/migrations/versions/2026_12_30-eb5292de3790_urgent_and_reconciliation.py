"""urgent and reconciliation: «Терміново», the right to «Звірка» and its marks
(docs/contracts/stages4-7.md)

Revision ID: eb5292de3790
Revises: 32b29bd63172
Create Date: 2026-12-30

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "eb5292de3790"
down_revision: str | Sequence[str] | None = "32b29bd63172"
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
    "document_undone",
]
NEW_ACTIONS = ["document_urgent", "reconcile_marked"]


def upgrade() -> None:
    op.add_column(
        "documents", sa.Column("urgent", sa.Boolean(), server_default=sa.false(), nullable=False)
    )
    op.add_column(
        "users", sa.Column("reconcile_all", sa.Boolean(), server_default=sa.false(), nullable=False)
    )
    op.add_column("users", sa.Column("reconcile_chief_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        op.f("fk_users_reconcile_chief_id_users"), "users", "users", ["reconcile_chief_id"], ["id"]
    )
    op.create_table(
        "reconcile_marks",
        sa.Column("document_id", sa.Integer(), nullable=False),
        sa.Column("found", sa.Boolean(), nullable=False),
        sa.Column("comment", sa.Text(), server_default="", nullable=False),
        sa.Column("by_id", sa.Integer(), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ["by_id"], ["users.id"], name=op.f("fk_reconcile_marks_by_id_users")
        ),
        sa.ForeignKeyConstraint(
            ["document_id"],
            ["documents.id"],
            name=op.f("fk_reconcile_marks_document_id_documents"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("document_id", name=op.f("pk_reconcile_marks")),
    )
    op.drop_constraint("action", "audit_log", type_="check")
    listed = ", ".join(f"'{v}'" for v in ACTIONS + NEW_ACTIONS)
    op.create_check_constraint("action", "audit_log", f"action IN ({listed})")


def downgrade() -> None:
    # the CHECK keeps the new actions: the audit log is never rewritten, not even here
    op.drop_table("reconcile_marks")
    op.drop_constraint(op.f("fk_users_reconcile_chief_id_users"), "users", type_="foreignkey")
    op.drop_column("users", "reconcile_chief_id")
    op.drop_column("users", "reconcile_all")
    op.drop_column("documents", "urgent")
