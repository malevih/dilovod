"""redesign: помічники, «ред.», notifications (docs/contracts/redesign.md)

Revision ID: c41f0a7d2b68
Revises: eb5292de3790
Create Date: 2026-12-31

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c41f0a7d2b68"
down_revision: str | Sequence[str] | None = "eb5292de3790"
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
    "document_urgent",
    "reconcile_marked",
]
NEW_ACTIONS = ["document_helpers"]


def upgrade() -> None:
    for column in ("summary_author_id", "summary_editor_id"):
        op.add_column("documents", sa.Column(column, sa.Integer(), nullable=True))
        op.create_foreign_key(
            op.f(f"fk_documents_{column}_users"), "documents", "users", [column], ["id"]
        )
    op.create_table(
        "document_helpers",
        sa.Column("document_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["document_id"],
            ["documents.id"],
            name=op.f("fk_document_helpers_document_id_documents"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_document_helpers_user_id_users")
        ),
        sa.PrimaryKeyConstraint("document_id", "user_id", name=op.f("pk_document_helpers")),
    )
    op.create_index(op.f("ix_document_helpers_user_id"), "document_helpers", ["user_id"])
    op.create_table(
        "notifications",
        sa.Column("id", sa.BigInteger(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("document_id", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("due", sa.Date(), nullable=True),
        sa.Column("at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["document_id"],
            ["documents.id"],
            name=op.f("fk_notifications_document_id_documents"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_notifications_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_notifications")),
        sa.UniqueConstraint("user_id", "document_id", "kind", "due", name="uq_notifications_due"),
    )
    op.create_index(op.f("ix_notifications_user_id"), "notifications", ["user_id"])
    op.create_index(op.f("ix_notifications_document_id"), "notifications", ["document_id"])
    op.drop_constraint("action", "audit_log", type_="check")
    listed = ", ".join(f"'{v}'" for v in ACTIONS + NEW_ACTIONS)
    op.create_check_constraint("action", "audit_log", f"action IN ({listed})")


def downgrade() -> None:
    # the CHECK keeps the new action: the audit log is never rewritten, not even here
    op.drop_table("notifications")
    op.drop_table("document_helpers")
    for column in ("summary_editor_id", "summary_author_id"):
        op.drop_constraint(op.f(f"fk_documents_{column}_users"), "documents", type_="foreignkey")
        op.drop_column("documents", column)
