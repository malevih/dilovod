"""Довідники: the lists people pick from instead of typing (ADR-0008).

One table for every list; ``Kind`` says which list a value belongs to. A value that is used is
never deleted, only switched off: old documents keep showing it, new ones cannot pick it.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum

from dilovod.domain.errors import InputError

MAX_NAME = 200


class Kind(StrEnum):
    CLASSIFICATION = "classification"  # гриф
    SOURCE = "source"  # звідки: підрозділ або зовнішній орган
    DOC_TYPE = "doc_type"  # вид документа: рапорт, лист…
    RESOLUTION = "resolution"  # типова резолюція
    RESULT = "result"  # результат виконання

    @property
    def label(self) -> str:
        return {
            Kind.CLASSIFICATION: "Грифи",
            Kind.SOURCE: "Звідки надходять",
            Kind.DOC_TYPE: "Види документів",
            Kind.RESOLUTION: "Типові резолюції",
            Kind.RESULT: "Результати виконання",
        }[self]


@dataclass(frozen=True, slots=True)
class Item:
    id: int
    kind: Kind
    name: str
    active: bool


def check_name(name: str) -> str:
    """Spaces at the ends and doubled inside are dropped: «Рапорт  » is «Рапорт»."""
    name = " ".join(name.split())
    if not name:
        raise InputError("Напишіть назву.")
    if len(name) > MAX_NAME:
        raise InputError(f"Назва: не довше за {MAX_NAME} символів.")
    return name
