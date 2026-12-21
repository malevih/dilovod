"""Rules for accounts: what a login looks like and whom an admin may block."""

from __future__ import annotations

import re

from dilovod.domain.errors import InputError
from dilovod.domain.values.ranks import Rank

MIN_PASSWORD = 8  # decided 24.10: short enough to remember, not to save in the browser
_LOGIN = re.compile(r"[a-z0-9][a-z0-9._-]{2,31}")


def normalize_login(login: str) -> str:
    """«  Olena.K » -> «olena.k»: logins are compared without case."""
    return login.strip().lower()


def check_login(login: str) -> str:
    """The normalized login, or InputError telling what is wrong."""
    login = normalize_login(login)
    if not _LOGIN.fullmatch(login):
        raise InputError(
            "Логін: від 3 до 32 символів — латинські літери, цифри, «.», «_» або «-», "
            "починається з літери чи цифри."
        )
    return login


MAX_NAME = 64


def check_name(value: str, what: str) -> str:
    """Прізвище or ім'я as typed, without the spaces around; InputError when empty."""
    value = " ".join(value.split())
    if not value:
        raise InputError(f"Вкажіть {what}.")
    if len(value) > MAX_NAME:
        raise InputError(f"{what.capitalize()}: не довше за {MAX_NAME} символів.")
    return value


def short_name(last_name: str, first_name: str, login: str) -> str:
    """«Коваленко О.» everywhere a person is shown; the login when no name was given
    (the first admin, made by the wizard, or accounts from before 1.3.0)."""
    if not last_name:
        return login
    return f"{last_name} {first_name[:1]}." if first_name else last_name


# 1.8: what a person may be in dilovod — officers up to полковник (Дмитрий 13.11)
RANKS: tuple[Rank, ...] = tuple(r for r in Rank if r is not Rank.BRIGADIER_GENERAL)


def check_rank(rank: str | None, *, required: bool) -> Rank | None:
    """The rank from the list, or InputError; None («не вказано») only where allowed."""
    if not rank:
        if required:
            raise InputError("Оберіть звання.")
        return None
    found = next((r for r in RANKS if r.value == rank), None)
    if found is None:
        raise InputError("Оберіть звання зі списку.")
    return found


def check_password(password: str) -> None:
    if len(password) < MIN_PASSWORD:
        raise InputError(f"Пароль має бути не коротшим за {MIN_PASSWORD} символів.")


def why_not_block(
    actor_id: int | None, target_id: int, target_is_admin: bool, active_admins: int
) -> str | None:
    """None if the block may go ahead, otherwise the reason shown to the admin.

    Agreed 24.10: nobody blocks themselves, and the last active admin stays,
    or nobody could manage users any more.
    """
    if actor_id == target_id:
        return "Не можна заблокувати самого себе."
    if target_is_admin and active_admins <= 1:
        return "Це останній активний адміністратор — його не можна заблокувати."
    return None
