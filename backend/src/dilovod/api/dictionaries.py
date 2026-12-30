"""Довідники (ADR-0008): every signed-in person reads; the admin changes."""

from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel

from dilovod.api.deps import AdminActor, CurrentActor
from dilovod.application.dictionaries import DictionaryBook
from dilovod.domain.dictionaries import Item, Kind

router = APIRouter(prefix="/api", tags=["dictionaries"])


class ItemIn(BaseModel):
    kind: Kind
    name: str


class ItemChange(BaseModel):
    name: str | None = None
    active: bool | None = None


class ItemOut(BaseModel):
    id: int
    kind: str
    name: str
    active: bool

    @classmethod
    def of(cls, item: Item) -> ItemOut:
        return cls(id=item.id, kind=item.kind.value, name=item.name, active=item.active)


class KindOut(BaseModel):
    kind: str
    label: str


def _book(request: Request) -> DictionaryBook:
    book: DictionaryBook = request.app.state.dictionaries
    return book


@router.get("/dictionaries/kinds")
def kinds(actor: CurrentActor) -> list[KindOut]:
    return [KindOut(kind=k.value, label=k.label) for k in Kind]


@router.get("/dictionaries")
def items(actor: CurrentActor, request: Request, all: bool = False) -> list[ItemOut]:
    """Active values; ``all=true``: switched off ones too (the admin's page)."""
    return [ItemOut.of(i) for i in _book(request).items(actor, with_inactive=all)]


@router.post("/dictionaries", status_code=201)
def add(body: ItemIn, actor: AdminActor, request: Request) -> ItemOut:
    return ItemOut.of(_book(request).add(body.kind, body.name, actor))


@router.patch("/dictionaries/{item_id}")
def change(item_id: int, body: ItemChange, actor: AdminActor, request: Request) -> ItemOut:
    return ItemOut.of(_book(request).change(item_id, actor, name=body.name, active=body.active))
