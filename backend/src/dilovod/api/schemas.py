"""What the API sends and receives. Pydantic lives here only, not in the domain."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field

from dilovod.domain.audit import AuditAction
from dilovod.infrastructure.db.accounts import AuditEntry, User


class LoginIn(BaseModel):
    login: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=200)


class UserOut(BaseModel):
    id: int
    login: str
    name: str  # «Коваленко О.», the login when no name was given
    role: str  # admin | superchief | chief | user
    role_label: str
    rank: str | None = None
    reconcile: bool = False  # the «Звірка» tab

    @classmethod
    def of(cls, user: User) -> UserOut:
        return cls(
            id=user.id,
            login=user.login,
            name=user.name,
            rank=user.rank,
            role=user.role.value,
            role_label=user.role.label,
            reconcile=user.reconcile,
        )


ACTION_LABELS = {
    AuditAction.LOGIN_OK: "Увійшов",
    AuditAction.LOGIN_FAILED: "Невдалий вхід",
    AuditAction.LOGIN_LOCKED: "Вхід заблоковано",
    AuditAction.LOGOUT: "Вийшов",
    AuditAction.USER_CREATED: "Створено користувача",
    AuditAction.PASSWORD_CHANGED: "Змінено пароль",
    AuditAction.USER_BLOCKED: "Заблоковано користувача",
    AuditAction.USER_UNBLOCKED: "Розблоковано користувача",
    AuditAction.USER_CHANGED: "Змінено користувача",
    AuditAction.SESSION_CLOSED: "Завершив сеанс",
    AuditAction.SESSION_IP_CHANGED: "Запит з іншої адреси",
    AuditAction.PROPOSAL_SENT: "Надіслав пропозицію",
    AuditAction.PROPOSAL_CHANGED: "Змінив стан пропозиції",
    AuditAction.PROFILE_CHANGED: "Змінив свій профіль",
    AuditAction.DICTIONARY_ADDED: "Додав значення довідника",
    AuditAction.DICTIONARY_CHANGED: "Змінив значення довідника",
    AuditAction.DOCUMENT_ASSIGNED: "Призначив виконавця",
    AuditAction.DOCUMENT_REASSIGNED: "Змінив виконавця",
    AuditAction.DOCUMENT_HELPERS: "Змінив помічників",
    AuditAction.DOCUMENT_FILLED: "Заповнив документ",
    AuditAction.DOCUMENT_COMPLETED: "Виконав документ",
    AuditAction.DOCUMENT_APPROVED: "Перевірив і закрив документ",
    AuditAction.DOCUMENT_RETURNED: "Повернув документ",
    AuditAction.DOCUMENT_REOPENED: "Відкрив документ знову",
    AuditAction.DOCUMENT_REGISTERED: "Зареєстрував вхідний",
    AuditAction.PREPARED_CREATED: "Створив підготовлений",
    AuditAction.PREPARED_CHANGED: "Змінив підготовлений",
    AuditAction.CASE_CREATED: "Завів справу",
    AuditAction.CASE_CHANGED: "Змінив відповідального за справу",
    AuditAction.DOCUMENT_FILED: "Долучив документ до справи",
    AuditAction.FILING_CHANGED: "Дописав том і аркуші",
    AuditAction.DOCUMENT_UNDONE: "Скасував дію",
    AuditAction.DOCUMENT_URGENT: "«Терміново»",
    AuditAction.RECONCILE_MARKED: "Звірка",
    AuditAction.ERRORS_SEEN: "Переглянув помилки програми",
    AuditAction.FAILED_LOGINS_SEEN: "Переглянув невдалі входи",
}


class AuditEntryOut(BaseModel):
    at: datetime
    login: str
    name: str  # «Коваленко О.»; the login itself when there is no name (the admin)
    ip: str | None
    user_agent: str
    action: str
    action_label: str
    object: str
    object_label: str
    details: str

    @classmethod
    def of(cls, entry: AuditEntry, people: dict[str, str] | None = None) -> AuditEntryOut:
        e = entry.event
        return cls(
            at=entry.at,
            login=e.login,
            name=(people or {}).get(e.login, e.login),
            ip=e.ip,
            user_agent=e.user_agent,
            action=e.action.value,
            action_label=ACTION_LABELS.get(e.action, e.action.value),
            object=e.object,
            object_label=e.object,
            details=e.details,
        )
