"""Migrations form one line (known-pitfalls: «два агента — дві міграції»).

Two branches made in parallel each add a migration after the same one: both merge cleanly in
Git, and `alembic upgrade head` then fails on the server with «multiple heads». Caught here,
before a PR is merged, without a database.
"""

from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory

BACKEND = Path(__file__).parents[2]


def _scripts() -> ScriptDirectory:
    config = Config(str(BACKEND / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND / "migrations"))
    return ScriptDirectory.from_config(config)


def test_one_head() -> None:
    heads = _scripts().get_heads()
    assert len(heads) == 1, f"several heads {heads}: point one down_revision at the other"


def test_every_migration_leads_back_to_the_first() -> None:
    scripts = _scripts()
    walked = list(scripts.walk_revisions())  # head → base; raises on a broken or looped chain
    assert len(walked) == len({r.revision for r in walked}) == len(list(scripts.walk_revisions()))
    assert walked[-1].down_revision is None
