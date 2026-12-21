"""Довідники: what a name may be."""

import pytest

from dilovod.domain.dictionaries import MAX_NAME, check_name
from dilovod.domain.errors import InputError


def test_spaces_are_tidied() -> None:
    assert check_name("  Рапорт   1  управління ") == "Рапорт 1 управління"


@pytest.mark.parametrize("bad", ["", "   ", "x" * (MAX_NAME + 1)])
def test_empty_or_too_long_is_refused(bad: str) -> None:
    with pytest.raises(InputError):
        check_name(bad)
