"""Login format and whom an admin may block."""

import pytest

from dilovod.domain.errors import InputError
from dilovod.domain.users import check_login, check_password, why_not_block


def test_login_is_normalized() -> None:
    assert check_login("  Olena.K ") == "olena.k"


@pytest.mark.parametrize("bad", ["ab", "олена", "has space", "-dash", "x" * 33])
def test_bad_logins(bad: str) -> None:
    with pytest.raises(InputError):
        check_login(bad)


def test_short_password() -> None:
    with pytest.raises(InputError):
        check_password("1234567")


def test_nobody_blocks_themselves() -> None:
    assert why_not_block(1, 1, target_is_admin=False, active_admins=3)


def test_the_last_active_admin_stays() -> None:
    assert why_not_block(1, 2, target_is_admin=True, active_admins=1)
    assert why_not_block(1, 2, target_is_admin=True, active_admins=2) is None
    assert why_not_block(1, 2, target_is_admin=False, active_admins=1) is None
