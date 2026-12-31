# ruff: noqa: S603, S607, S108 — runs the PostgreSQL client tools on test paths
"""The panel's restore (deploy/start.ps1, $RestoreScript) against a newer schema: «Відновити з
копії» and «Відкотити оновлення» failed once a newer version had added tables (found 31.12)."""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import URL, make_url

ROOT = Path(__file__).parents[3]
OLDER = "32b29bd63172"  # before the marks of «Звірка» and the bell


@pytest.fixture
def scratch() -> Iterator[URL]:
    url = os.environ.get("TEST_DATABASE_URL")
    if not url or not all(shutil.which(t) for t in ("pg_dump", "pg_restore", "psql")):
        pytest.skip("needs TEST_DATABASE_URL and the PostgreSQL client tools")
    name = f"dilovod_restore_{uuid.uuid4().hex[:8]}"
    admin = create_engine(url, isolation_level="AUTOCOMMIT")
    with admin.connect() as c:
        c.execute(text(f'CREATE DATABASE "{name}"'))
    try:
        yield make_url(url).set(database=name)
    finally:
        with admin.connect() as c:
            c.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        admin.dispose()


def _migrate(url: URL, revision: str) -> None:
    engine = create_engine(url)
    with engine.begin() as connection:
        config = Config(str(ROOT / "backend" / "alembic.ini"))
        config.attributes["connection"] = connection
        command.upgrade(config, revision)
    engine.dispose()


def _tools(url: URL) -> dict[str, str]:
    host = url.host or str(url.query.get("host") or "localhost")
    env = {**os.environ, "PGHOST": host, "PGUSER": url.username or ""}
    return env | {"PGPORT": str(url.port or 5432), "PGPASSWORD": url.password or ""}


def _restore(url: URL, dump: Path) -> int:
    """The panel's line; only the paths and the names of the container differ here."""
    source = (ROOT / "deploy" / "start.ps1").read_text(encoding="utf-8-sig")
    match = re.search(r"^\$RestoreScript = '(.*)'\s*$", source, re.MULTILINE)
    assert match, "$RestoreScript not found in start.ps1"
    script = match.group(1).replace("''", "'")
    assert '"' not in script  # it goes through the quoting of Windows arguments
    script = script.replace("-U dilovod -d dilovod", f"-d {url.database}")
    script = script.replace("/tmp/dilovod-restore", str(dump.with_suffix("")))
    return subprocess.run(["sh", "-c", script], env=_tools(url), check=False).returncode


def test_a_copy_of_an_older_version_comes_back_over_a_newer_one(
    scratch: URL, tmp_path: Path
) -> None:
    _migrate(scratch, OLDER)
    engine = create_engine(scratch)
    with engine.begin() as c:
        c.execute(text("INSERT INTO users (login, password_hash) VALUES ('anna', 'x')"))
    dump = tmp_path / "copy.dump"
    subprocess.run(
        ["pg_dump", "-Fc", "-d", str(scratch.database), "-f", str(dump)],
        env=_tools(scratch),
        check=True,
    )
    _migrate(scratch, "head")
    with engine.begin() as c:
        c.execute(text("DELETE FROM users"))
    engine.dispose()

    assert _restore(scratch, dump) == 0

    with engine.connect() as c:
        assert "notifications" not in inspect(c).get_table_names()
        assert c.scalar(text("SELECT version_num FROM alembic_version")) == OLDER
        assert c.scalars(text("SELECT login FROM users")).all() == ["anna"]
    engine.dispose()
    _migrate(scratch, "head")  # what the program does at its start


def test_a_broken_copy_changes_nothing(scratch: URL, tmp_path: Path) -> None:
    engine = create_engine(scratch)
    with engine.begin() as c:
        c.execute(text("CREATE TABLE kept (id int)"))
    dump = tmp_path / "copy.dump"
    dump.write_bytes(b"PGDMP not really")
    assert _restore(scratch, dump) != 0
    with engine.connect() as c:
        assert "kept" in inspect(c).get_table_names()
    engine.dispose()
