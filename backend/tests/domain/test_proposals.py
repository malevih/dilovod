from __future__ import annotations

import pytest

from dilovod.domain.errors import InputError
from dilovod.domain.proposals import MAX_LENGTH, ProposalStatus, proposal_text


def test_text_is_trimmed_and_must_say_something() -> None:
    assert proposal_text("  Пошук по ДСК \n") == "Пошук по ДСК"
    with pytest.raises(InputError):
        proposal_text(" \n ")
    with pytest.raises(InputError):
        proposal_text("я" * (MAX_LENGTH + 1))


def test_every_status_has_a_label() -> None:
    assert [s.label for s in ProposalStatus] == ["Нова", "Прийнято", "Зроблено", "Відхилено"]
