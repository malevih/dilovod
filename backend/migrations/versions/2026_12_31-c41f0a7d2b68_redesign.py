"""redesign: «ред.», notifications (docs/contracts/redesign.md)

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


def upgrade() -> None:
    for column in ("summary_author_id", "summary_editor_id"):
        op.add_column("documents", sa.Column(column, sa.Integer(), nullable=True))
        op.create_foreign_key(
            op.f(f"fk_documents_{column}_users"), "documents", "users", [column], ["id"]
        )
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


def downgrade() -> None:
    op.drop_table("notifications")
    for column in ("summary_editor_id", "summary_author_id"):
        op.drop_constraint(op.f(f"fk_documents_{column}_users"), "documents", type_="foreignkey")
        op.drop_column("documents", column)
