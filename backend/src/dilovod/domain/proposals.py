"""«Пропозиції» (1.7.0, Дмитрий 13.11): anyone writes what to change in the program; only the
admin reads them and sets a стан for himself. The author gets no list and no notification.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum

from dilovod.domain.errors import InputError

MAX_LENGTH = 3000


class ProposalStatus(StrEnum):
    NEW = "new"
    ACCEPTED = "accepted"
    DONE = "done"
    REJECTED = "rejected"

    @property
    def label(self) -> str:
        return _LABELS[self]


_LABELS = {
    ProposalStatus.NEW: "Нова",
    ProposalStatus.ACCEPTED: "Прийнято",
    ProposalStatus.DONE: "Зроблено",
    ProposalStatus.REJECTED: "Відхилено",
}


def proposal_text(text: str) -> str:
    """What is saved: the text without spaces around it; empty or too long is refused."""
    text = text.strip()
    if not text:
        raise InputError("Напишіть пропозицію.")
    if len(text) > MAX_LENGTH:
        raise InputError(f"Пропозиція задовга: до {MAX_LENGTH} символів.")
    return text


@dataclass(frozen=True, slots=True)
class Proposal:
    id: int
    text: str
    author: str  # «Коваленко О.»; the login when there is no name
    created_at: datetime
    status: ProposalStatus
