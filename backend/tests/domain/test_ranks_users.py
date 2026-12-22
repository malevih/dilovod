"""Звання in dilovod (1.8): officers up to полковник; an admin may have none."""

from __future__ import annotations

import pytest

from dilovod.domain.errors import InputError
from dilovod.domain.users import RANKS, check_rank
from dilovod.domain.values.ranks import Rank


def test_officers_without_the_general() -> None:
    assert [r.value for r in RANKS] == [
        "молодший лейтенант",
        "лейтенант",
        "старший лейтенант",
        "капітан",
        "майор",
        "підполковник",
        "полковник",
    ]
    assert Rank.BRIGADIER_GENERAL not in RANKS


def test_check_rank() -> None:
    assert check_rank("капітан", required=True) is Rank.CAPTAIN
    assert check_rank(None, required=False) is None
    assert check_rank("", required=False) is None
    with pytest.raises(InputError, match=r"Оберіть звання\."):
        check_rank(None, required=True)
    with pytest.raises(InputError, match="зі списку"):
        check_rank("бригадний генерал", required=True)
    with pytest.raises(InputError, match="зі списку"):
        check_rank("генералісимус", required=False)
