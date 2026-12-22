"""Alembic: migrations for the tables in dilovod.infrastructure.db.models.

Run from backend/ with DATABASE_URL set:
    uv run alembic upgrade head                         # apply
    uv run alembic revision --autogenerate -m "what"    # new migration after a model change
"""

from __future__ import annotations

from alembic import context
from sqlalchemy import Connection

from dilovod.infrastructure.db.models import Base
from dilovod.infrastructure.db.session import database_url, make_engine

target_metadata = Base.metadata


def _run(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
        render_as_batch=False,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_offline() -> None:
    """Print SQL instead of running it: `alembic upgrade head --sql`."""
    context.configure(url=database_url(), target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_online() -> None:
    # Tests pass their own connection, so migrations run inside the test database.
    connection = context.config.attributes.get("connection")
    if connection is not None:
        _run(connection)
        return
    with make_engine().connect() as connection:
        _run(connection)


if context.is_offline_mode():
    run_offline()
else:
    run_online()
