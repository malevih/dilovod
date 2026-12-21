"""Command line.

    uv run --env-file ../.env python -m dilovod create-user LOGIN [--admin]   (asks the password,
        or reads one line from stdin when it is not a terminal)
    uv run --env-file ../.env python -m dilovod audit-export [--days N] > audit.csv
    python -m dilovod reset-password LOGIN   (new password from stdin or asked; unblocks)
    python -m dilovod seed-dictionaries FILE.json   (starting довідники; adds what is missing)

Exit code: 0 done, 2 wrong usage.
"""

from __future__ import annotations

import argparse
import csv
import getpass
import json
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy.orm import Session, sessionmaker

from dilovod.application.auth import Auth
from dilovod.application.dictionaries import DictionaryBook
from dilovod.application.users import Users
from dilovod.domain.audit import SYSTEM, Actor, Role
from dilovod.domain.dictionaries import Kind
from dilovod.domain.errors import InputError
from dilovod.domain.users import check_name
from dilovod.infrastructure.db.accounts import Accounts
from dilovod.infrastructure.db.session import make_engine, make_sessions, transaction

PANEL = Actor("панель керування", is_admin=True)  # who, in the audit log, for server-side commands


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="dilovod")
    commands = parser.add_subparsers(dest="command", required=True)
    user = commands.add_parser("create-user", help="add a user who can log in")
    user.add_argument("login")
    user.add_argument("--admin", action="store_true", help="also sees the audit log")
    user.add_argument("--last-name", default="", help="прізвище (optional)")
    user.add_argument("--first-name", default="", help="ім'я (optional)")
    audit = commands.add_parser("audit-export", help="audit log as CSV to stdout")
    audit.add_argument("--days", type=int, default=None, help="only the last N days")
    reset = commands.add_parser("reset-password", help="new password for a user (emergency)")
    reset.add_argument("login")
    seed = commands.add_parser("seed-dictionaries", help="add the starting довідники from JSON")
    seed.add_argument("file", type=Path)
    args = parser.parse_args(argv)

    if args.command == "create-user":
        return _create_user(args.login, args.last_name, args.first_name, admin=args.admin)
    if args.command == "reset-password":
        return _reset_password(args.login)
    if args.command == "seed-dictionaries":
        return _seed_dictionaries(args.file)
    return _audit_export(args.days)


def _sessions() -> sessionmaker[Session]:
    return make_sessions(make_engine())


def _password() -> str | None:
    """Asked twice on a terminal; one line from stdin when a script pipes it in."""
    if sys.stdin.isatty():
        password = getpass.getpass("Пароль: ")
        if password != getpass.getpass("Ще раз: "):
            print("Паролі не збігаються.", file=sys.stderr)
            return None
        return password
    # start.ps1, CI: one line, never shown on screen. Windows with the «UTF-8 for
    # worldwide language support» setting puts a byte-order mark first: not part of it.
    return sys.stdin.readline().lstrip("\ufeff").rstrip("\r\n")


def _reset_password(login: str) -> int:
    password = _password()
    if password is None:
        return 2
    sessions = _sessions()
    try:
        user = Users(sessions, Auth(sessions)).reset_password(login, password, PANEL)
    except InputError as exc:
        print(exc, file=sys.stderr)
        return 2
    print(f"Пароль для «{user.login}» змінено.")
    return 0


def _create_user(login: str, last_name: str, first_name: str, *, admin: bool = False) -> int:
    password = _password()
    if password is None:
        return 2
    try:
        role = Role.ADMIN if admin else Role.USER
        if last_name or first_name:  # the name is optional here: the panel asks only the login
            last_name, first_name = (
                check_name(last_name, "прізвище"),
                check_name(first_name, "ім'я"),
            )
        user = Auth(_sessions()).create_user(login, password, SYSTEM, role, last_name, first_name)
    except InputError as exc:
        print(exc, file=sys.stderr)
        return 2
    print(f"Створено користувача «{user.login}» ({user.role.label}).")
    return 0


def _seed_dictionaries(path: Path) -> int:
    """{"classification": ["…"], "resolution": ["…"], "result": ["…"]}: keys are ``Kind`` values."""
    try:
        raw = json.loads(path.read_text(encoding="utf-8-sig"))
        values = {Kind(kind): [str(name) for name in names] for kind, names in raw.items()}
        added = DictionaryBook(_sessions()).seed(values, PANEL)
    except (OSError, ValueError, AttributeError, TypeError, InputError) as exc:
        print(f"{path}: {exc}", file=sys.stderr)
        return 2
    print(f"Додано значень: {added}.")
    return 0


def _audit_export(days: int | None) -> int:
    since = datetime.now(UTC) - timedelta(days=days) if days else None
    out = csv.writer(sys.stdout)
    out.writerow(["at", "login", "ip", "action", "object", "details", "user_agent"])
    with transaction(_sessions()) as session:
        for entry in Accounts(session).audit_log(since):
            e = entry.event
            out.writerow(
                [
                    entry.at.isoformat(),
                    e.login,
                    e.ip or "",
                    e.action,
                    e.object,
                    e.details,
                    e.user_agent,
                ]
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
