"""Audit log: who did what, when and from which machine. Only ever appended to."""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum


class Role(StrEnum):
    ADMIN = "admin"  # accounts, lists, the audit log, the error journal
    SUPERCHIEF = "superchief"  # суперначальник: registers incoming documents, sees everything
    CHIEF = "chief"  # начальник: sets the executor and the department's deadline
    USER = "user"  # співробітник

    @property
    def label(self) -> str:
        return {
            Role.ADMIN: "адміністратор",
            Role.SUPERCHIEF: "суперначальник",
            Role.CHIEF: "начальник",
        }.get(self, "співробітник")


class AuditAction(StrEnum):
    LOGIN_OK = "login_ok"
    LOGIN_FAILED = "login_failed"
    LOGIN_LOCKED = "login_locked"  # refused: too many failed attempts
    LOGOUT = "logout"
    USER_CREATED = "user_created"
    PASSWORD_CHANGED = "password_changed"  # noqa: S105 (a name, the password is never logged)
    USER_BLOCKED = "user_blocked"
    USER_UNBLOCKED = "user_unblocked"
    ERRORS_SEEN = "errors_seen"  # an admin looked at the error journal
    FAILED_LOGINS_SEEN = "failed_logins_seen"  # an admin looked at the failed logins
    USER_CHANGED = "user_changed"  # name or role changed by an admin (1.3.0)
    SESSION_CLOSED = "session_closed"  # «Завершити» in «Активні сеанси» (1.6.2)
    SESSION_IP_CHANGED = "session_ip_changed"  # a request from another address (1.6.4)
    PROPOSAL_SENT = "proposal_sent"  # «Пропозиції» (1.7.0)
    PROPOSAL_CHANGED = "proposal_changed"  # an admin set its стан
    PROFILE_CHANGED = "profile_changed"  # a person changed his own name or rank («Мій профіль»)
    DICTIONARY_ADDED = "dictionary_added"  # a value added to a довідник
    DICTIONARY_CHANGED = "dictionary_changed"  # renamed, switched off or on
    DOCUMENT_ASSIGNED = "document_assigned"  # the first виконавець
    DOCUMENT_REASSIGNED = "document_reassigned"  # another виконавець, or handed to a начальник
    DOCUMENT_HELPERS = "document_helpers"  # помічники added or taken off (redesign.md, rule 3)
    DOCUMENT_FILLED = "document_filled"
    DOCUMENT_COMPLETED = "document_completed"  # «Виконано»
    DOCUMENT_APPROVED = "document_approved"  # reviewed and closed
    DOCUMENT_RETURNED = "document_returned"
    DOCUMENT_REOPENED = "document_reopened"
    DOCUMENT_REGISTERED = "document_registered"  # a new вхідний
    PREPARED_CREATED = "prepared_created"
    PREPARED_CHANGED = "prepared_changed"
    CASE_CREATED = "case_created"
    CASE_CHANGED = "case_changed"  # another відповідальний
    DOCUMENT_FILED = "document_filed"  # put in a справа
    FILING_CHANGED = "filing_changed"  # том, аркуші, місцезнаходження
    DOCUMENT_UNDONE = "document_undone"  # «Скасувати» (stage2-roles.md, rules 9–13)
    DOCUMENT_URGENT = "document_urgent"  # «Терміново» set or taken off (stages4-7.md, rule 1)
    RECONCILE_MARKED = "reconcile_marked"  # «є» / «не знайдено» (stages4-7.md, rule 15)


@dataclass(frozen=True, slots=True)
class AuditEvent:
    action: AuditAction
    login: str  # who (for a failed login: the login that was typed)
    ip: str | None = None  # the machine
    user_agent: str = ""
    object: str = ""  # "user:12", "proposal:3"
    details: str = ""  # short, human
    user_id: int | None = None
    before: str = ""  # what «Скасувати» restores: JSON, only for the actions it can undo


@dataclass(frozen=True, slots=True)
class Actor:
    """Who is acting and from where; every scenario call carries one."""

    login: str
    user_id: int | None = None
    ip: str | None = None
    user_agent: str = ""
    is_admin: bool = False
    role: Role = Role.USER

    def event(
        self, action: AuditAction, object: str = "", details: str = "", before: str = ""
    ) -> AuditEvent:
        return AuditEvent(
            action, self.login, self.ip, self.user_agent, object, details, self.user_id, before
        )


SYSTEM = Actor("system", is_admin=True, role=Role.ADMIN)  # command line and tests
