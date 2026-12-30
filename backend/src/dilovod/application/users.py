"""What an admin does on the «Користувачі» page. The API lets only admins call it."""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy.orm import Session, sessionmaker

from dilovod.application.auth import Auth
from dilovod.domain.audit import Actor, AuditAction, Role
from dilovod.domain.errors import InputError
from dilovod.domain.users import check_name, check_rank, normalize_login, why_not_block
from dilovod.infrastructure.db.accounts import Accounts
from dilovod.infrastructure.db.session import transaction
from dilovod.infrastructure.db.users import UserDirectory, UserRecord


class Users:
    def __init__(self, sessions: sessionmaker[Session], auth: Auth) -> None:
        self.sessions = sessions
        self.auth = auth

    def all(self) -> list[UserRecord]:
        with transaction(self.sessions) as session:
            return UserDirectory(session).all()

    def create(
        self,
        login: str,
        password: str,
        role: Role,
        actor: Actor,
        last_name: str = "",
        first_name: str = "",
        rank: str | None = None,
    ) -> UserRecord:
        """From the web: прізвище, ім'я and звання required (1.8: the base of people fills at
        once); користувач or керівник only, an admin is made on the server (wizard, panel)."""
        _web_role(role)
        last_name, first_name = check_name(last_name, "прізвище"), check_name(first_name, "ім'я")
        chosen = check_rank(rank, required=True)
        user = self.auth.create_user(
            login, password, actor, role, last_name, first_name, chosen.value if chosen else None
        )
        with transaction(self.sessions) as session:
            return UserDirectory(session).get(user.id)

    def update(
        self,
        user_id: int,
        last_name: str,
        first_name: str,
        role: Role,
        actor: Actor,
        rank: str | None = None,
    ) -> UserRecord:
        """New name, rank or role (співробітник, начальник, суперначальник). An admin's role
        is not changed here; an admin may stay without a rank."""
        last_name, first_name = check_name(last_name, "прізвище"), check_name(first_name, "ім'я")
        with transaction(self.sessions) as session:
            directory = UserDirectory(session)
            user = directory.get(user_id)
            if user.role is Role.ADMIN and role is not Role.ADMIN:
                raise InputError(
                    "Роль адміністратора змінюється лише на сервері, у панелі керування."
                )
            if user.role is not Role.ADMIN:
                _web_role(role)
            chosen = check_rank(rank, required=user.role is not Role.ADMIN)
            new_rank = chosen.value if chosen else None
            changes = []
            if (user.last_name, user.first_name) != (last_name, first_name):
                changes.append(f"ім'я: {user.name} → {last_name} {first_name[:1]}.")
            if user.role is not role:
                changes.append(f"роль: {user.role.label} → {role.label}")
            if user.rank != new_rank:
                changes.append(f"звання: {user.rank or '—'} → {new_rank or '—'}")
            if not changes:
                return user
            directory.update(user_id, last_name, first_name, role, new_rank)
            Accounts(session).record(
                actor.event(
                    AuditAction.USER_CHANGED,
                    f"user:{user_id}",
                    f"{user.login}: " + "; ".join(changes),
                )
            )
            return directory.get(user_id)

    def set_chief(self, user_id: int, chief_id: int | None, actor: Actor) -> UserRecord:
        """Whose підлеглий he is: a начальник sees the справи of his people."""
        with transaction(self.sessions) as session:
            directory = UserDirectory(session)
            user = directory.get(user_id)
            chief = directory.get(chief_id) if chief_id is not None else None
            if chief is not None and chief.role is not Role.CHIEF:
                raise InputError("Начальником може бути лише людина з роллю «начальник».")
            if chief is not None and chief.id == user.id:
                raise InputError("Людина не може бути начальником сама собі.")
            if user.role in (Role.ADMIN, Role.SUPERCHIEF) and chief is not None:
                raise InputError(f"У {user.role.label}а немає начальника.")
            if user.chief_id == chief_id:
                return user
            before = directory.get(user.chief_id).name if user.chief_id else "—"
            directory.set_chief(user_id, chief_id)
            Accounts(session).record(
                actor.event(
                    AuditAction.USER_CHANGED,
                    f"user:{user_id}",
                    f"{user.login}: начальник {before} → {chief.name if chief else '—'}",
                )
            )
            return directory.get(user_id)

    def set_reconcile(
        self, user_id: int, everything: bool, chief_id: int | None, actor: Actor
    ) -> UserRecord:
        """Who may do «Звірка» and of what (stages4-7.md, rule 13)."""
        with transaction(self.sessions) as session:
            directory = UserDirectory(session)
            user = directory.get(user_id)
            if everything and chief_id is not None:
                raise InputError("Звірка: усе або відділ одного начальника.")
            chief = directory.get(chief_id) if chief_id is not None else None
            if chief is not None and chief.role is not Role.CHIEF:
                raise InputError("Оберіть начальника зі списку.")
            if user.role is Role.ADMIN and (everything or chief):
                raise InputError("Адміністратор не робить звірку.")
            if (user.reconcile_all, user.reconcile_chief_id) == (everything, chief_id):
                return user
            said = "усе" if everything else f"відділ {chief.name}" if chief else "—"
            directory.set_reconcile(user_id, everything, chief_id)
            Accounts(session).record(
                actor.event(
                    AuditAction.USER_CHANGED, f"user:{user_id}", f"{user.login}: звірка {said}"
                )
            )
            return directory.get(user_id)

    def set_password(self, user_id: int, password: str, actor: Actor) -> None:
        """New password; the user is logged out everywhere."""
        password_hash = Auth.hash_password(password)
        with transaction(self.sessions) as session:
            user = UserDirectory(session).get(user_id)
            accounts = Accounts(session)
            accounts.set_password_hash(user_id, password_hash)
            accounts.close_sessions_of(user_id)
            accounts.record(
                actor.event(AuditAction.PASSWORD_CHANGED, f"user:{user_id}", user.login)
            )

    def reset_password(self, login: str, password: str, actor: Actor) -> UserRecord:
        """The control panel's emergency button: new password, unblocked, logged out.

        For a forgotten admin password, run on the server itself (no web login needed).
        """
        password_hash = Auth.hash_password(password)
        with transaction(self.sessions) as session:
            accounts = Accounts(session)
            found = accounts.credentials(normalize_login(login))
            if found is None:
                raise InputError(f"Користувача «{login}» немає.")
            user = found[0]
            directory = UserDirectory(session)
            accounts.set_password_hash(user.id, password_hash)
            accounts.close_sessions_of(user.id)
            if user.blocked_at is not None:
                directory.set_blocked(user.id, None)
                accounts.record(
                    actor.event(AuditAction.USER_UNBLOCKED, f"user:{user.id}", user.login)
                )
            accounts.record(
                actor.event(
                    AuditAction.PASSWORD_CHANGED,
                    f"user:{user.id}",
                    f"{user.login} (панель керування)",
                )
            )
            return directory.get(user.id)

    def block(self, user_id: int, actor: Actor) -> None:
        with transaction(self.sessions) as session:
            directory = UserDirectory(session)
            user = directory.get(user_id)
            if user.blocked_at is not None:
                return
            reason = why_not_block(
                actor.user_id, user_id, user.role is Role.ADMIN, directory.active_admins()
            )
            if reason:
                raise InputError(reason)
            directory.set_blocked(user_id, datetime.now(UTC))
            accounts = Accounts(session)
            accounts.close_sessions_of(user_id)
            accounts.record(actor.event(AuditAction.USER_BLOCKED, f"user:{user_id}", user.login))

    def unblock(self, user_id: int, actor: Actor) -> None:
        with transaction(self.sessions) as session:
            directory = UserDirectory(session)
            user = directory.get(user_id)
            if user.blocked_at is None:
                return
            directory.set_blocked(user_id, None)
            Accounts(session).record(
                actor.event(AuditAction.USER_UNBLOCKED, f"user:{user_id}", user.login)
            )


def _web_role(role: Role) -> None:
    if role is Role.ADMIN:
        raise InputError("Роль адміністратора призначають лише на сервері.")
