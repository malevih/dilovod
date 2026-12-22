"""Live updates in one API process (ADR-0032): one LISTEN connection, many open tabs.

The listener takes every ``pg_notify`` on ``dilovod_events`` and hands it to the hub; the hub
puts it into each subscriber's bounded queue. A tab whose queue is full is dropped (its
stream ends, the browser reconnects and reloads). After the listener reconnects every tab
gets ``resync``: events sent while it was away are lost.
"""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

import psycopg
from sqlalchemy.engine import make_url

from dilovod.domain.live import CHANNEL, RESYNC

log = logging.getLogger("dilovod.live")
QUEUE_SIZE = 100  # events a tab may be behind before it is dropped
BACKOFF = (1, 2, 5, 10, 30)  # seconds between reconnects, the last one repeats

Event = dict[str, Any]


class Subscriber:
    def __init__(self, user_id: int | None = None) -> None:
        self.queue: asyncio.Queue[Event] = asyncio.Queue(QUEUE_SIZE)
        self.dropped = False
        self.user_id = user_id  # whose tab: «зараз у мережі» (1.7.0)


class Hub:
    def __init__(self) -> None:
        self.subscribers: set[Subscriber] = set()

    def subscribe(self, user_id: int | None = None) -> Subscriber:
        subscriber = Subscriber(user_id)
        self.subscribers.add(subscriber)
        return subscriber

    def online(self) -> set[int]:
        """Who has dilovod open right now: a tab keeps its live stream (1.7.0)."""
        return {s.user_id for s in self.subscribers if s.user_id is not None}

    def unsubscribe(self, subscriber: Subscriber) -> None:
        self.subscribers.discard(subscriber)

    def publish(self, event: Event) -> None:
        for subscriber in list(self.subscribers):
            try:
                subscriber.queue.put_nowait(event)
            except asyncio.QueueFull:
                log.warning("live: a slow tab is dropped, it will reconnect")
                subscriber.dropped = True
                self.subscribers.discard(subscriber)


def libpq_url(database_url: str) -> str:
    """SQLAlchemy's ``postgresql+psycopg://`` as psycopg itself wants it."""
    return make_url(database_url).set(drivername="postgresql").render_as_string(hide_password=False)


async def listen(database_url: str, hub: Hub) -> None:
    """Forever: LISTEN, hand every notification to the hub; reconnect after any error."""
    failures = 0
    connected_before = False
    while True:
        try:
            async with await psycopg.AsyncConnection.connect(
                libpq_url(database_url), autocommit=True
            ) as connection:
                await connection.execute(f"LISTEN {CHANNEL}")
                if connected_before:
                    log.info("live: listener reconnected")
                    hub.publish({"action": RESYNC})
                connected_before = True
                failures = 0
                async for notification in connection.notifies():
                    try:
                        hub.publish(json.loads(notification.payload))
                    except ValueError:
                        log.exception(f"live: bad payload {notification.payload[:200]!r}")
                raise psycopg.OperationalError("the notification stream ended")
        except asyncio.CancelledError:
            raise
        except Exception:
            delay = BACKOFF[min(failures, len(BACKOFF) - 1)]
            failures += 1
            log.exception(f"live: listener failed, reconnecting in {delay} s")
            await asyncio.sleep(delay)
