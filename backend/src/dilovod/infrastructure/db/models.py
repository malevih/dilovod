"""Tables. The domain does not import this module: the repository maps rows to domain objects.

Enums are stored as their string values (VARCHAR + CHECK), so a new value needs a
migration but no PostgreSQL enum type to alter.
"""

from __future__ import annotations

from datetime import date, datetime
from enum import StrEnum

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    Enum,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    String,
    Text,
    UniqueConstraint,
    false,
    func,
    true,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship
from sqlalchemy.types import DateTime

from dilovod.domain.audit import AuditAction, Role
from dilovod.domain.cases import Location
from dilovod.domain.dictionaries import Kind
from dilovod.domain.documents import DocKind, Review
from dilovod.domain.error_events import ErrorKind
from dilovod.domain.proposals import ProposalStatus

# Stable constraint names, so migrations can drop and rename them.
NAMING = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING)


def _enum(kind: type[StrEnum], name: str, length: int = 16) -> Enum:
    return Enum(
        kind,
        name=name,
        native_enum=False,
        create_constraint=True,
        values_callable=lambda members: [m.value for m in members],
        length=length,
    )


def _now() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=func.now())


class UserRow(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    login: Mapped[str] = mapped_column(String(64), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[Role] = mapped_column(_enum(Role, "role"), server_default=Role.USER.value)
    last_name: Mapped[str] = mapped_column(String(64), server_default="")  # 1.3.0
    first_name: Mapped[str] = mapped_column(String(64), server_default="")
    rank: Mapped[str | None] = mapped_column(String(32))  # 1.8: «капітан»; None: не вказано
    created_at: Mapped[datetime] = _now()
    blocked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # None: active
    # his начальник: whose підлеглий he is (prepared-and-cases, rule 1)
    chief_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    # «Звірка» (stages4-7.md, rule 13): everything, or the відділ of one начальник, or nothing
    reconcile_all: Mapped[bool] = mapped_column(Boolean, server_default=false())
    reconcile_chief_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))


class SessionRow(Base):
    """A login session: the browser keeps the token, the database only its hash."""

    __tablename__ = "sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = _now()
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_seen_at: Mapped[datetime] = _now()  # idle sessions end (1.2.1)
    ip: Mapped[str | None] = mapped_column(String(45))
    user_agent: Mapped[str] = mapped_column(String(300), server_default="")  # 1.6.2
    # 1.6.4: a request came from another address than the sign-in (ADR-0036)
    ip_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    other_ip: Mapped[str | None] = mapped_column(String(45))  # the last such address; None = «—»


class SessionHistoryRow(Base):
    """1.7.0: a session that ended (signed out, closed, expired) — for «Статистика» only.

    The ``sessions`` table holds only sessions that may still work; a row moves here when
    it is deleted, so how long people stay and who was active when is not lost.
    """

    __tablename__ = "session_history"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime] = _now()


class ProposalRow(Base):
    """«Пропозиції» (1.7.0): what a person wants changed in the program."""

    __tablename__ = "proposals"

    id: Mapped[int] = mapped_column(primary_key=True)
    author_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = _now()
    status: Mapped[ProposalStatus] = mapped_column(
        _enum(ProposalStatus, "proposal_status"), server_default=ProposalStatus.NEW.value
    )
    status_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    author: Mapped[UserRow | None] = relationship()


class AuditRow(Base):
    """Append-only: the application never updates or deletes these rows."""

    __tablename__ = "audit_log"
    __table_args__ = (Index("ix_audit_log_login_at", "login", "at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), index=True
    )
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    login: Mapped[str] = mapped_column(String(64))
    ip: Mapped[str | None] = mapped_column(String(45))
    user_agent: Mapped[str] = mapped_column(String(300), default="")
    action: Mapped[AuditAction] = mapped_column(_enum(AuditAction, "action", length=32))
    object: Mapped[str] = mapped_column(String(64), default="")
    details: Mapped[str] = mapped_column(Text, default="")
    # the state before the action, for «Скасувати» (stage2-roles.md, rule 10); "" for the rest
    before: Mapped[str] = mapped_column(Text, default="", server_default="")


class ErrorEventRow(Base):
    """The error journal: one row per distinct error, with how often it happened."""

    __tablename__ = "error_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    fingerprint: Mapped[str] = mapped_column(String(40), unique=True)
    kind: Mapped[ErrorKind] = mapped_column(_enum(ErrorKind, "kind"))
    message: Mapped[str] = mapped_column(Text)
    detail: Mapped[str] = mapped_column(Text, default="")
    path: Mapped[str] = mapped_column(String(300), default="")
    login: Mapped[str] = mapped_column(String(64), default="")
    request_id: Mapped[str] = mapped_column(String(16), default="")
    first_at: Mapped[datetime] = _now()
    last_at: Mapped[datetime] = _now()
    count: Mapped[int] = mapped_column(Integer, default=1)
    seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class MarkRow(Base):
    """When an admin last looked at something («Переглянуто»), by name."""

    __tablename__ = "admin_marks"

    name: Mapped[str] = mapped_column(String(32), primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class DictionaryItemRow(Base):
    """One value of a довідник (ADR-0008). Sorted with the ``uk_numeric`` collation (ADR-0004)."""

    __tablename__ = "dictionary_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[Kind] = mapped_column(_enum(Kind, "kind", length=16))
    name: Mapped[str] = mapped_column(String(200, collation="uk_numeric"))
    active: Mapped[bool] = mapped_column(Boolean, server_default=true())
    created_at: Mapped[datetime] = _now()


# «Рапорт» and «рапорт» are one value of one list
Index(
    "uq_dictionary_items_kind_name",
    DictionaryItemRow.kind,
    func.lower(DictionaryItemRow.name),
    unique=True,
)


class DocumentRow(Base):
    """What is known about an incoming document (never the document itself) and who does what
    with it. The rules: domain/documents.py; docs/contracts/two-chiefs.md."""

    __tablename__ = "documents"
    __table_args__ = (
        CheckConstraint("executor_id IS NOT NULL OR review = 'open'", name="executor_first"),
        CheckConstraint("executor_id IS NOT NULL OR chief_id IS NULL", name="chief_has_executor"),
        CheckConstraint("dept_deadline <= super_deadline", name="dept_deadline"),
        CheckConstraint("sheets > 0", name="sheets"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[str] = mapped_column(String(64, collation="uk_numeric"))  # ADR-0004
    doc_date: Mapped[date] = mapped_column(Date)
    super_deadline: Mapped[date] = mapped_column(Date)
    chief_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), index=True)
    executor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), index=True)
    dept_deadline: Mapped[date | None] = mapped_column(Date)
    review: Mapped[Review] = mapped_column(
        _enum(Review, "review"), server_default=Review.OPEN.value
    )
    classification_id: Mapped[int | None] = mapped_column(ForeignKey("dictionary_items.id"))
    summary: Mapped[str] = mapped_column(Text, server_default="")
    copy_number: Mapped[str] = mapped_column(String(32), server_default="")
    sheets: Mapped[int | None] = mapped_column(Integer)
    note: Mapped[str] = mapped_column(Text, server_default="")
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _now()
    kind: Mapped[DocKind] = mapped_column(
        _enum(DocKind, "doc_kind"), server_default=DocKind.INCOMING.value
    )
    resolution_id: Mapped[int | None] = mapped_column(ForeignKey("dictionary_items.id"))
    result_id: Mapped[int | None] = mapped_column(ForeignKey("dictionary_items.id"))
    prepared_id: Mapped[int | None] = mapped_column(ForeignKey("documents.id"))
    urgent: Mapped[bool] = mapped_column(Boolean, server_default=false())  # «Терміново»
    summary_author_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    summary_editor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))  # «ред.»

    chief: Mapped[UserRow | None] = relationship(foreign_keys=chief_id)
    executor: Mapped[UserRow | None] = relationship(foreign_keys=executor_id)
    summary_editor: Mapped[UserRow | None] = relationship(foreign_keys=summary_editor_id)
    helpers: Mapped[list[UserRow]] = relationship(
        secondary=lambda: DocumentHelperRow.__table__, order_by="UserRow.last_name"
    )
    addressees: Mapped[list[DocumentAddresseeRow]] = relationship(
        order_by="DocumentAddresseeRow.user_id"
    )


class DocumentAddresseeRow(Base):
    """The розпис: whom the суперначальник addressed the document to."""

    __tablename__ = "document_addressees"

    document_id: Mapped[int] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True, index=True)
    # as what he was addressed: a співробітник who becomes a начальник later does not start to lead
    as_chief: Mapped[bool] = mapped_column(Boolean)

    user: Mapped[UserRow] = relationship()


class DocumentHelperRow(Base):
    """Помічники of the виконавець (docs/contracts/redesign.md, rule 1)."""

    __tablename__ = "document_helpers"

    document_id: Mapped[int] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True, index=True)


class NotificationRow(Base):
    """One line of a person's bell (redesign.md, rules 14–16): stays until it is read."""

    __tablename__ = "notifications"
    # a reminder about one deadline is written once; the rest have no ``due`` and may repeat
    __table_args__ = (
        UniqueConstraint("user_id", "document_id", "kind", "due", name="uq_notifications_due"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    document_id: Mapped[int] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[str] = mapped_column(String(32))  # an AuditAction, «tomorrow» or «overdue»
    title: Mapped[str] = mapped_column(String(200))
    due: Mapped[date | None] = mapped_column(Date)
    at: Mapped[datetime] = _now()
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# 13/412 once among the prepared ones; incoming numbers repeat (senders differ)
Index(
    "uq_documents_prepared_number",
    func.lower(DocumentRow.number),
    unique=True,
    postgresql_where=DocumentRow.kind == DocKind.PREPARED,
)


class CaseRow(Base):
    """A справа: what documents are filed in."""

    __tablename__ = "cases"

    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[str] = mapped_column(String(64, collation="uk_numeric"))
    title: Mapped[str] = mapped_column(String(300), server_default="")
    classification_id: Mapped[int | None] = mapped_column(ForeignKey("dictionary_items.id"))
    responsible_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    created_at: Mapped[datetime] = _now()

    responsible: Mapped[UserRow] = relationship()


Index("uq_cases_number", func.lower(CaseRow.number), unique=True)


class FilingRow(Base):
    """A document in a справа; one справа per document."""

    __tablename__ = "filings"
    __table_args__ = (CheckConstraint("volume > 0", name="volume"),)

    document_id: Mapped[int] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE"), primary_key=True
    )
    case_id: Mapped[int] = mapped_column(ForeignKey("cases.id"), index=True)
    added_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    added_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    volume: Mapped[int | None] = mapped_column(Integer)
    sheets: Mapped[str] = mapped_column(String(32), server_default="")
    location: Mapped[Location] = mapped_column(
        _enum(Location, "location"), server_default=Location.IN_CASE.value
    )

    case: Mapped[CaseRow] = relationship()


class ReconcileMarkRow(Base):
    """The last «є» / «не знайдено» for a document (stages4-7.md, rule 15); earlier ones are in
    the audit log."""

    __tablename__ = "reconcile_marks"

    document_id: Mapped[int] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE"), primary_key=True
    )
    found: Mapped[bool] = mapped_column(Boolean)
    comment: Mapped[str] = mapped_column(Text, server_default="")
    by_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    at: Mapped[datetime] = _now()

    by: Mapped[UserRow] = relationship()
