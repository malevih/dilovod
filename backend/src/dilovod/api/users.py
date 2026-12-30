"""«Користувачі»: admin only. Accounts are blocked, never deleted (the audit keeps names)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from dilovod.api.deps import AdminActor
from dilovod.application.users import Users
from dilovod.domain.audit import Role
from dilovod.infrastructure.db.users import UserRecord

router = APIRouter(prefix="/api/users", tags=["users"])


class UserIn(BaseModel):
    login: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=200)
    last_name: str = Field(min_length=1, max_length=64)
    first_name: str = Field(min_length=1, max_length=64)
    role: Literal["user", "chief", "superchief"] = "user"  # an admin is made on the server only
    rank: str | None = Field(default=None, max_length=32)  # 1.8: required, checked inside


class UserChangeIn(BaseModel):
    last_name: str = Field(min_length=1, max_length=64)
    first_name: str = Field(min_length=1, max_length=64)
    role: Literal["admin", "superchief", "chief", "user"]
    rank: str | None = Field(default=None, max_length=32)  # 1.8; an admin may have none


class ChiefIn(BaseModel):
    chief_id: int | None


class ReconcileIn(BaseModel):
    everything: bool = False
    chief_id: int | None = None  # the відділ of this начальник; neither: no «Звірка»


class PasswordIn(BaseModel):
    password: str = Field(min_length=1, max_length=200)


class UserRowOut(BaseModel):
    id: int
    login: str
    last_name: str
    first_name: str
    rank: str | None  # 1.8: None — не вказано
    name: str  # «Коваленко О.», the login when no name was given
    role: str  # admin | superchief | chief | user
    role_label: str
    created_at: datetime
    last_login: datetime | None
    blocked: bool
    blocked_at: datetime | None
    chief_id: int | None
    reconcile_all: bool
    reconcile_chief_id: int | None

    @classmethod
    def of(cls, u: UserRecord) -> UserRowOut:
        return cls(
            id=u.id,
            login=u.login,
            last_name=u.last_name,
            first_name=u.first_name,
            rank=u.rank,
            name=u.name,
            role=u.role.value,
            role_label=u.role.label,
            created_at=u.created_at,
            last_login=u.last_login,
            blocked=u.blocked_at is not None,
            blocked_at=u.blocked_at,
            chief_id=u.chief_id,
            reconcile_all=u.reconcile_all,
            reconcile_chief_id=u.reconcile_chief_id,
        )


def _users(request: Request) -> Users:
    users: Users = request.app.state.users
    return users


@router.get("")
def all_users(actor: AdminActor, request: Request) -> list[UserRowOut]:
    return [UserRowOut.of(u) for u in _users(request).all()]


@router.post("", status_code=201)
def create_user(body: UserIn, actor: AdminActor, request: Request) -> UserRowOut:
    user = _users(request).create(
        body.login,
        body.password,
        Role(body.role),
        actor,
        body.last_name,
        body.first_name,
        body.rank,
    )
    return UserRowOut.of(user)


@router.patch("/{user_id}")
def change_user(
    user_id: int, body: UserChangeIn, actor: AdminActor, request: Request
) -> UserRowOut:
    user = _users(request).update(
        user_id, body.last_name, body.first_name, Role(body.role), actor, body.rank
    )
    return UserRowOut.of(user)


@router.put("/{user_id}/reconcile")
def set_reconcile(
    user_id: int, body: ReconcileIn, actor: AdminActor, request: Request
) -> UserRowOut:
    return UserRowOut.of(
        _users(request).set_reconcile(user_id, body.everything, body.chief_id, actor)
    )


@router.put("/{user_id}/chief")
def set_chief(user_id: int, body: ChiefIn, actor: AdminActor, request: Request) -> UserRowOut:
    return UserRowOut.of(_users(request).set_chief(user_id, body.chief_id, actor))


@router.post("/{user_id}/password", status_code=204)
def set_password(user_id: int, body: PasswordIn, actor: AdminActor, request: Request) -> None:
    _users(request).set_password(user_id, body.password, actor)


@router.post("/{user_id}/block", status_code=204)
def block(user_id: int, actor: AdminActor, request: Request) -> None:
    _users(request).block(user_id, actor)


@router.post("/{user_id}/unblock", status_code=204)
def unblock(user_id: int, actor: AdminActor, request: Request) -> None:
    _users(request).unblock(user_id, actor)
