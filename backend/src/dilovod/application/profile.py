"""«Мій профіль» (1.8, Дмитрий 13.11): a person changes his own прізвище, ім'я, звання and
password. The login is changed by nobody but the admin (it is not here at all)."""

from __future__ import annotations

from sqlalchemy.orm import Session, sessionmaker

from dilovod.application.auth import Auth
from dilovod.domain.audit import Actor, AuditAction, Role
from dilovod.domain.errors import InputError
from dilovod.domain.users import check_name, check_rank
from dilovod.infrastructure.db.accounts import Accounts
from dilovod.infrastructure.db.session import transaction
from dilovod.infrastructure.db.users import UserDirectory, UserRecord

WRONG_PASSWORD = "Поточний пароль невірний."  # noqa: S105 (a message, not a password)


class Profile:
    def __init__(self, sessions: sessionmaker[Session]) -> None:
        self.sessions = sessions

    def get(self, actor: Actor) -> UserRecord:
        with transaction(self.sessions) as session:
            return UserDirectory(session).get(_me(actor))

    def update(self, actor: Actor, last_name: str, first_name: str, rank: str | None) -> UserRecord:
        """Name and rank. An admin may stay without a rank («бог програми», 13.11)."""
        last_name, first_name = check_name(last_name, "прізвище"), check_name(first_name, "ім'я")
        with transaction(self.sessions) as session:
            directory = UserDirectory(session)
            me = directory.get(_me(actor))
            chosen = check_rank(rank, required=me.role is not Role.ADMIN)
            new_rank = chosen.value if chosen else None
            changes = []
            if (me.last_name, me.first_name) != (last_name, first_name):
                changes.append(f"ім'я: {me.name} → {last_name} {first_name[:1]}.")
            if me.rank != new_rank:
                changes.append(f"звання: {me.rank or '—'} → {new_rank or '—'}")
            if not changes:
                return me
            directory.update(me.id, last_name, first_name, me.role, new_rank)
            Accounts(session).record(
                actor.event(
                    AuditAction.PROFILE_CHANGED,
                    f"user:{me.id}",
                    f"{me.login}: " + "; ".join(changes),
                )
            )
            return directory.get(me.id)

    def change_password(self, actor: Actor, token: str, current: str, new: str) -> int:
        """The person's own password: the current one first. His other sessions end, this
        browser stays signed in. Returns how many sessions were ended."""
        password_hash = Auth.hash_password(new)  # InputError: too short
        with transaction(self.sessions) as session:
            accounts = Accounts(session)
            found = accounts.credentials(actor.login)
            if found is None or not Auth.password_matches(current, found[1]):
                raise InputError(WRONG_PASSWORD)
            user = found[0]
            accounts.set_password_hash(user.id, password_hash)
            closed = accounts.close_other_sessions(user.id, token)
            accounts.record(
                actor.event(AuditAction.PASSWORD_CHANGED, f"user:{user.id}", f"{user.login} (сам)")
            )
            if closed:  # the closed tabs learn it at once (live stream, 1.6.2)
                accounts.record(
                    actor.event(
                        AuditAction.SESSION_CLOSED,
                        f"user:{user.id}",
                        f"{user.login}: усі інші ({closed}), новий пароль",
                    )
                )
            return closed


def _me(actor: Actor) -> int:
    if actor.user_id is None:
        raise InputError("Увійдіть, щоб змінити профіль.")
    return actor.user_id
