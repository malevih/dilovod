"""Errors the developer must see, the program's own, never the person's mistakes.

Three kinds (03.11): an unexpected error in the API (the person saw a code), an
error in someone's browser, and a silent failure (a file that could not be read,
a .doc that did not convert). The same error again is one row with a count.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum


class ErrorKind(StrEnum):
    API = "api"
    BROWSER = "browser"


_NUMBERS = re.compile(r"\d+")


@dataclass(frozen=True, slots=True)
class ErrorEvent:
    kind: ErrorKind
    message: str  # one line: what happened
    detail: str = ""  # traceback or stack, for the developer
    path: str = ""  # API path or page
    login: str = ""
    request_id: str = ""  # the code the person saw
    where: str = ""  # what makes «the same error»: exception and place; message if empty

    @property
    def fingerprint(self) -> str:
        """Same kind and place = the same error, whatever the ids and numbers in it."""
        key = f"{self.kind}|{_NUMBERS.sub('#', self.where or self.message)}"
        return hashlib.sha256(key.encode()).hexdigest()[:40]


@dataclass(frozen=True, slots=True)
class ErrorSummary:
    id: int
    kind: ErrorKind
    message: str
    detail: str
    path: str
    login: str
    request_id: str
    first_at: datetime
    last_at: datetime
    count: int
    seen: bool
