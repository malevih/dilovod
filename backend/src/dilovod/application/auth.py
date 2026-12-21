"""Log in, log out, who is this. Every attempt goes to the audit log."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta

from pwdlib import PasswordHash
from sqlalchemy.orm import Session, sessionmaker

from dilovod.domain.audit import Actor, AuditAction, Role
from dilovod.domain.errors import InputError
from dilovod.domain.sessions import STRICT_IP, ip_differs, limits
from dilovod.domain.users import MIN_PASSWORD, check_login, check_password
from dilovod.infrastructure.db.accounts import Accounts, User
from dilovod.infrastructure.db.session import transaction

LOCK_AFTER = 5  # failed attempts in a row…
LOCK_FOR = timedelta(minutes=15)  # …lock the login for this long
# how long a session lives: domain.sessions (by role, 1.6.2)
__all__ = [
    "MIN_PASSWORD",
    "Auth",
    "LockedError",
    "LoginError",
]

_hasher = PasswordHash.recommended()  # argon2
# Checked against when the login does not exist, so both cases take the same time.
_DUMMY_HASH = _hasher.hash("not-a-real-password")


class LoginError(InputError):
    """Wrong login or password (the message never says which)."""


class LockedError(InputError):
    """Too many failed attempts."""


class Auth:
    def __init__(self, sessions: sessionmaker[Session]) -> None:
        self.sessions = sessions

    def create_user(
        self,
        login: str,
        password: str,
        by: Actor,
        role: Role = Role.USER,
        last_name: str = "",
        first_name: str = "",
        rank: str | None = None,
    ) -> User:
        login = check_login(login)
        check_password(password)
        with transaction(self.sessions) as session:
            accounts = Accounts(session)
            if found := accounts.credentials(login):
                blocked = " (заблокований — його можна розблокувати)" if found[0].blocked_at else ""
                raise InputError(f"Логін «{login}» уже зайнятий{blocked}.")
            user = accounts.create_user(
                login, _hasher.hash(password), role, last_name, first_name, rank
            )
            accounts.record(
                by.event(
                    AuditAction.USER_CREATED,
                    f"user:{user.id}",
                    f"{user.login}, {user.name} ({role.label})",
                )
            )
            return user

    def login(self, login: str, password: str, client: Actor) -> tuple[User, str]:
        """Check the password and open a session; returns the session token."""
        login = login.strip().lower()
        attempt = Actor(login, None, client.ip, client.user_agent)
        refusal: InputError = LoginError("Невірний логін або пароль.")
        with transaction(self.sessions) as session:  # the refusal is logged, then raised
            accounts = Accounts(session)
            failed = accounts.failed_logins_since(login, datetime.now(UTC) - LOCK_FOR)
            if failed >= LOCK_AFTER:
                accounts.record(attempt.event(AuditAction.LOGIN_LOCKED))
                refusal = LockedError(
                    f"Забагато спроб. Спробуйте через {int(LOCK_FOR.total_seconds() // 60)} хвилин."
                )
            else:
                found = accounts.credentials(login)
                valid, new_hash = _hasher.verify_and_update(
                    password, found[1] if found else _DUMMY_HASH
                )
                if found and valid and found[0].blocked_at is None:
                    user = found[0]
                    if new_hash:  # argon2 settings changed: store the stronger hash
                        accounts.set_password_hash(user.id, new_hash)
                    token = accounts.open_session(
                        user, client.ip, limits(user.role).lifetime, client.user_agent
                    )
                    accounts.record(
                        Actor(user.login, user.id, client.ip, client.user_agent).event(
                            AuditAction.LOGIN_OK
                        )
                    )
                    return user, token
                if found and valid:  # right password, blocked: say so, it is no secret then
                    refusal = LoginError(
                        "Обліковий запис заблоковано. Зверніться до адміністратора."
                    )
                    accounts.record(attempt.event(AuditAction.LOGIN_FAILED, details="заблоковано"))
                else:
                    accounts.record(attempt.event(AuditAction.LOGIN_FAILED))
                    left = LOCK_AFTER - failed - 1
                    if 0 < left <= 2:  # warn before the lock, not after it
                        refusal = LoginError(
                            f"Невірний логін або пароль. Залишилось спроб: {left}."
                        )
        raise refusal

    @staticmethod
    def password_matches(password: str, password_hash: str) -> bool:
        return _hasher.verify(password, password_hash)

    @staticmethod
    def hash_password(password: str) -> str:
        check_password(password)
        return _hasher.hash(password)

    def user(self, token: str, *, touch: bool = True, client: Actor | None = None) -> User | None:
        """``touch=False``: only check (the live stream, ADR-0032), the session stays idle.
        ``client``: where the request came from — checked against the sign-in (ADR-0036);
        None only where the address does not matter (the error journal names the person)."""
        with transaction(self.sessions) as session:
            accounts = Accounts(session)
            found = accounts.session_by_token(token, touch=touch)
            if found is None or client is None or not ip_differs(found.ip, client.ip):
                return found.user if found else None
            user = found.user
            event = Actor(user.login, user.id, client.ip, client.user_agent).event(
                AuditAction.SESSION_IP_CHANGED,
                f"user:{user.id}",
                f"вхід з {found.ip}, запит з {client.ip or '—'}",
            )
            if STRICT_IP:
                accounts.close_session(token)
                accounts.record(replace(event, details=f"{event.details}; сеанс завершено"))
                return None
            if not found.ip_changed or found.other_ip != client.ip:  # once per new address
                accounts.mark_ip_changed(found.session_id, client.ip)
                accounts.record(event)
            return user

    def logout(self, token: str, actor: Actor) -> None:
        with transaction(self.sessions) as session:
            accounts = Accounts(session)
            accounts.close_session(token)
            accounts.close_expired_sessions()
            accounts.record(actor.event(AuditAction.LOGOUT))
