"""«Мій профіль» (1.8): everyone signed in — his own name, rank and password."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Cookie, Request
from pydantic import BaseModel, Field

from dilovod.api.deps import COOKIE, CurrentActor
from dilovod.application.profile import Profile
from dilovod.domain.users import RANKS
from dilovod.infrastructure.db.users import UserRecord

router = APIRouter(prefix="/api/profile", tags=["profile"])
Token = Annotated[str | None, Cookie(alias=COOKIE)]


class ProfileOut(BaseModel):
    login: str
    last_name: str
    first_name: str
    rank: str | None  # None: не вказано
    ranks: list[str]  # what may be chosen, lowest first

    @classmethod
    def of(cls, u: UserRecord) -> ProfileOut:
        return cls(
            login=u.login,
            last_name=u.last_name,
            first_name=u.first_name,
            rank=u.rank,
            ranks=[r.value for r in RANKS],
        )


class ProfileIn(BaseModel):
    last_name: str = Field(min_length=1, max_length=64)
    first_name: str = Field(min_length=1, max_length=64)
    rank: str | None = Field(default=None, max_length=32)


class OwnPasswordIn(BaseModel):
    current: str = Field(min_length=1, max_length=200)
    password: str = Field(min_length=1, max_length=200)


class ClosedOut(BaseModel):
    closed: int  # other sessions ended


def _profile(request: Request) -> Profile:
    profile: Profile = request.app.state.profile
    return profile


@router.get("")
def my_profile(actor: CurrentActor, request: Request) -> ProfileOut:
    return ProfileOut.of(_profile(request).get(actor))


@router.patch("")
def change_profile(body: ProfileIn, actor: CurrentActor, request: Request) -> ProfileOut:
    user = _profile(request).update(actor, body.last_name, body.first_name, body.rank)
    return ProfileOut.of(user)


@router.post("/password")
def change_password(
    body: OwnPasswordIn, actor: CurrentActor, request: Request, token: Token = None
) -> ClosedOut:
    closed = _profile(request).change_password(actor, token or "", body.current, body.password)
    return ClosedOut(closed=closed)
