"""The password a script pipes into create-user / reset-password."""

import io
import sys

import pytest

from dilovod import __main__ as cli


@pytest.mark.parametrize(
    "piped",
    [
        "Qwer1234\n",
        "Qwer1234\r\n",
        "﻿Qwer1234\n",  # Windows with «UTF-8 for worldwide language support»
        "Qwer1234\n﻿",  # the mark written when the pipe closes
    ],
)
def test_piped_password(monkeypatch: pytest.MonkeyPatch, piped: str) -> None:
    monkeypatch.setattr(sys, "stdin", io.StringIO(piped))
    assert cli._password() == "Qwer1234"
