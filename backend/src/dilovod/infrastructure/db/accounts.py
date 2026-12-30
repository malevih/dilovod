"""Users, login sessions and the audit log."""

from __future__ import annotations

import hashlib
import secrets
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import ColumnElement, delete, func, insert, select, update
from sqlalchemy.orm import Session

from dilovod.domain.audit import AuditAction, AuditEvent, Role
from dilovod.domain.sessions import device, is_alive
from dilovod.domain.users import short_name
from dilovod.infrastructure.db.models import AuditRow, SessionHistoryRow, SessionRow, UserRow
from dilovod.infrastructure.db.notifications import publish


@dataclass(frozen=True, slots=True)
class LastChange:
    """The newest journal entry about an object (stage2-roles.md, rule 11)."""

    user_id: int | None
    action: AuditAction
    before: str
    seconds_ago: float


@dataclass(frozen=True, slots=True)
class User:
    id: int
    login: str
    role: Role = Role.USER
    blocked_at: datetime | None = None  # a blocked user cannot log in
    last_name: str = ""
    first_name: str = ""
    rank: str | None = None  # 1.8: «капітан»; None: не вказано
    reconcile: bool = False  # may do «Звірка» (stages4-7.md, rule 13)

    @property
    def is_admin(self) -> bool:
        return self.role is Role.ADMIN

    @property
    def name(self) -> str:
        """«Коваленко О.», or the login when no name was given."""
        return short_name(self.last_name, self.first_name, self.login)


@dataclass(frozen=True, slots=True)
class LoginSession:
    """One signed-in browser, as «Активні сеанси» shows it."""

    id: int
    started_at: datetime
    last_seen_at: datetime
    device: str  # «Edge · Windows»
    ip: str | None  # of the sign-in; None = «—» (on the server past the relay)
    current: bool  # the session this request came with
    ip_changed: bool = False  # 1.6.4: a request has come from another address (ADR-0036)
    other_ip: str | None = None  # the last such address; None = «—»


@dataclass(frozen=True, slots=True)
class SignedIn:
    """The session a request came with (1.6.4: and the address it is bound to)."""

    user: User
    session_id: int
    ip: str | None  # of the sign-in; None = not bound (ADR-0036)
    ip_changed: bool  # a request has come from another address
    other_ip: str | None  # the last such address; None = «—»


@dataclass(frozen=True, slots=True)
class AuditEntry:
    at: datetime
    event: AuditEvent


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Accounts:
    def __init__(self, session: Session) -> None:
        self.session = session

    # --- users ------------------------------------------------------------------

    def create_user(
        self,
        login: str,
        password_hash: str,
        role: Role = Role.USER,
        last_name: str = "",
        first_name: str = "",
        rank: str | None = None,
    ) -> User:
        row = UserRow(
            login=login.strip().lower(),
            password_hash=password_hash,
            role=role,
            last_name=last_name,
            first_name=first_name,
            rank=rank,
        )
        self.session.add(row)
        self.session.flush()
        return User(row.id, row.login, row.role, None, row.last_name, row.first_name, row.rank)

    def credentials(self, login: str) -> tuple[User, str] | None:
        """The user and the stored password hash, for checking a password."""
        row = self.session.scalar(select(UserRow).where(UserRow.login == login.strip().lower()))
        if row is None:
            return None
        user = User(
            row.id,
            row.login,
            row.role,
            row.blocked_at,
            row.last_name,
            row.first_name,
            row.rank,
            row.reconcile_all or row.reconcile_chief_id is not None,
        )
        return user, row.password_hash

    def set_password_hash(self, user_id: int, password_hash: str) -> None:
        row = self.session.get(UserRow, user_id)
        if row is not None:
            row.password_hash = password_hash

    # --- sessions ---------------------------------------------------------------

    def open_session(
        self, user: User, ip: str | None, lifetime: timedelta, user_agent: str = ""
    ) -> str:
        """A new random token; only its hash is stored."""
        token = secrets.token_urlsafe(32)
        self.session.add(
            SessionRow(
                token_hash=_hash(token),
                user_id=user.id,
                expires_at=datetime.now(UTC) + lifetime,
                ip=ip,
                user_agent=user_agent[:300],
            )
        )
        self.session.flush()
        return token

    def user_by_token(self, token: str, *, touch: bool = True) -> User | None:
        found = self.session_by_token(token, touch=touch)
        return found.user if found else None

    def session_by_token(self, token: str, *, touch: bool = True) -> SignedIn | None:
        """The session and its user while the session is alive for the role he has now
        (``domain.sessions``: lifetime and idle time, OWASP).

        Every request that finds the session marks it used (at most once a minute);
        ``touch=False`` only looks (the live stream must not keep an idle session alive).
        """
        row = self.session.execute(
            select(
                UserRow.id,
                UserRow.login,
                UserRow.role,
                UserRow.last_name,
                UserRow.first_name,
                UserRow.rank,
                UserRow.reconcile_all,
                UserRow.reconcile_chief_id,
                SessionRow.id.label("session_id"),
                SessionRow.created_at,
                SessionRow.last_seen_at,
                SessionRow.ip,
                SessionRow.ip_changed_at,
                SessionRow.other_ip,
                func.now().label("now"),
            )
            .join(SessionRow, SessionRow.user_id == UserRow.id)
            .where(
                SessionRow.token_hash == _hash(token),
                SessionRow.expires_at > func.now(),
                UserRow.blocked_at.is_(None),
            )
        ).first()
        if row is None or not is_alive(row.role, row.created_at, row.last_seen_at, row.now):
            return None
        if touch:
            self._touch(row.session_id)
        user = User(
            row.id,
            row.login,
            row.role,
            None,
            row.last_name,
            row.first_name,
            row.rank,
            row.reconcile_all or row.reconcile_chief_id is not None,
        )
        return SignedIn(user, row.session_id, row.ip, row.ip_changed_at is not None, row.other_ip)

    def mark_ip_changed(self, session_id: int, ip: str | None) -> None:
        """1.6.4: a request came from ``ip`` (None = «—»), not from the sign-in's address."""
        self.session.execute(
            update(SessionRow)
            .where(SessionRow.id == session_id)
            .values(ip_changed_at=func.now(), other_ip=ip)
        )

    def _touch(self, session_id: int) -> None:
        self.session.execute(
            update(SessionRow)
            .where(
                SessionRow.id == session_id,
                SessionRow.last_seen_at < func.now() - timedelta(minutes=1),
            )
            .values(last_seen_at=func.now())
        )

    def sessions_of(self, user_id: int, current_token: str | None = None) -> list[LoginSession]:
        """The person's sessions that still work, the newest first («Активні сеанси»)."""
        current = _hash(current_token) if current_token else None
        rows = self.session.execute(
            select(SessionRow, UserRow.role, func.now().label("now"))
            .join(UserRow, UserRow.id == SessionRow.user_id)
            .where(SessionRow.user_id == user_id, SessionRow.expires_at > func.now())
            .order_by(SessionRow.created_at.desc(), SessionRow.id.desc())
        ).all()
        return [
            LoginSession(
                s.id,
                s.created_at,
                s.last_seen_at,
                device(s.user_agent),
                s.ip,
                s.token_hash == current,
                s.ip_changed_at is not None,
                s.other_ip,
            )
            for s, role, now in rows
            if is_alive(role, s.created_at, s.last_seen_at, now)
        ]

    def close_session_of(self, user_id: int, session_id: int) -> bool:
        """«Завершити» one session of this person; False when there was none."""
        return self._end(SessionRow.id == session_id, SessionRow.user_id == user_id) > 0

    def close_other_sessions(self, user_id: int, keep_token: str) -> int:
        """«Завершити всі інші»: every session of the person except this one; how many."""
        return self._end(SessionRow.user_id == user_id, SessionRow.token_hash != _hash(keep_token))

    def close_session(self, token: str) -> None:
        self._end(SessionRow.token_hash == _hash(token))

    def close_sessions_of(self, user_id: int) -> int:
        """Log the user out everywhere (blocked, the password was changed, «Завершити всі»)."""
        return self._end(SessionRow.user_id == user_id)

    def close_expired_sessions(self) -> None:
        self._end(SessionRow.expires_at <= func.now())

    def _end(self, *where: ColumnElement[bool]) -> int:
        """Delete the sessions; each goes to ``session_history`` first (1.7.0, «Статистика»)."""
        self.session.execute(
            insert(SessionHistoryRow).from_select(
                ["user_id", "started_at", "last_seen_at"],
                select(SessionRow.user_id, SessionRow.created_at, SessionRow.last_seen_at).where(
                    *where
                ),
            )
        )
        return len(
            self.session.execute(delete(SessionRow).where(*where).returning(SessionRow.id)).all()
        )

    # --- audit ------------------------------------------------------------------

    def record(self, event: AuditEvent) -> None:
        self.session.add(
            AuditRow(
                user_id=event.user_id,
                login=event.login[:64],
                ip=event.ip,
                user_agent=event.user_agent[:300],
                action=event.action,
                object=event.object[:64],
                details=event.details,
                before=event.before,
            )
        )
        publish(self.session, event)  # live updates and notifications (ADR-0032)

    def last_change(self, object: str) -> LastChange | None:
        """The newest journal entry about ``object``, with its age by the database clock."""
        row = self.session.execute(
            select(
                AuditRow.user_id,
                AuditRow.action,
                AuditRow.before,
                func.extract("epoch", func.now() - AuditRow.at),
            )
            .where(AuditRow.object == object)
            .order_by(AuditRow.id.desc())
            .limit(1)
        ).first()
        return LastChange(row[0], row[1], row[2], float(row[3])) if row else None

    def history(self, object: str) -> list[tuple[datetime, str, AuditEvent]]:
        """The journal of one thing, newest first; the same person's saves in a row are one line."""
        rows = self.session.execute(
            select(AuditRow, UserRow)
            .outerjoin(UserRow, UserRow.id == AuditRow.user_id)
            .where(AuditRow.object == object)
            .order_by(AuditRow.id.desc())
        )
        out: list[tuple[datetime, str, AuditEvent]] = []
        for row, user in rows:
            name = short_name(user.last_name, user.first_name, user.login) if user else row.login
            event = AuditEvent(row.action, row.login, details=row.details, user_id=row.user_id)
            if out and (out[-1][1], out[-1][2]) == (name, event):
                continue
            out.append((row.at, name, event))
        return out

    def failed_logins_since(self, login: str, since: datetime) -> int:
        """Failed attempts not older than ``since`` and after the last fresh start:
        a successful login, or an admin who set a new password or unblocked the user
        (the panel's «Скинути пароль» must open the door at once, not in 15 minutes)."""
        last_ok = self.session.scalar(
            select(func.max(AuditRow.at)).where(
                AuditRow.login == login, AuditRow.action == AuditAction.LOGIN_OK
            )
        )
        user_id = self.session.scalar(select(UserRow.id).where(UserRow.login == login))
        last_reset = None
        if user_id is not None:
            last_reset = self.session.scalar(
                select(func.max(AuditRow.at)).where(
                    AuditRow.object == f"user:{user_id}",
                    AuditRow.action.in_([AuditAction.PASSWORD_CHANGED, AuditAction.USER_UNBLOCKED]),
                )
            )
        start = max([since, *(t for t in (last_ok, last_reset) if t is not None)])
        return (
            self.session.scalar(
                select(func.count()).where(
                    AuditRow.login == login,
                    AuditRow.action == AuditAction.LOGIN_FAILED,
                    AuditRow.at > start,
                )
            )
            or 0
        )

    def audit_log(
        self, since: datetime | None = None, *, newest_first: bool = False, limit: int | None = None
    ) -> Iterator[AuditEntry]:
        order = (
            (AuditRow.at.desc(), AuditRow.id.desc()) if newest_first else (AuditRow.at, AuditRow.id)
        )
        query = select(AuditRow).order_by(*order).limit(limit)
        if since is not None:
            query = query.where(AuditRow.at >= since)
        for row in self.session.scalars(query):
            yield AuditEntry(
                row.at,
                AuditEvent(
                    row.action,
                    row.login,
                    row.ip,
                    row.user_agent,
                    row.object,
                    row.details,
                    row.user_id,
                ),
            )
