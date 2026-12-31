"""/api/events through a real uvicorn: three people, three open streams, each gets only what
is his, with «own» right."""

from __future__ import annotations

import json
import queue
import socket
import threading
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx2 as httpx
import pytest
import uvicorn
from sqlalchemy.orm import Session, sessionmaker

from dilovod.api.app import create_app
from dilovod.application.auth import Auth
from dilovod.domain.audit import SYSTEM, Role

from .battle_kit import PASSWORD, settings_for

LAST = "user_changed"  # the last action of the scenario


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


@pytest.fixture
def url(committing_sessions: sessionmaker[Session], tmp_path: Path) -> Iterator[str]:
    auth = Auth(committing_sessions)
    auth.create_user("root", PASSWORD, SYSTEM, Role.ADMIN, "Адмін", "Головний")
    auth.create_user("boss", PASSWORD, SYSTEM, Role.CHIEF, "Мельник", "Андрій")
    auth.create_user("anna", PASSWORD, SYSTEM, Role.USER, "Шевченко", "Анна")
    port = _free_port()
    config = uvicorn.Config(
        create_app(settings_for(tmp_path / "storage")),
        port=port,
        log_level="warning",
        timeout_graceful_shutdown=1,  # open streams end, as in the image
    )
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.05)
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    thread.join(timeout=10)


def _client(url: str, login: str) -> httpx.Client:
    client = httpx.Client(base_url=url, timeout=10)
    assert client.post("/api/login", json={"login": login, "password": PASSWORD}).is_success
    return client


class Stream:
    """An open /api/events read in a thread; data lines land in ``events``."""

    def __init__(self, client: httpx.Client) -> None:
        self.events: queue.Queue[dict[str, Any]] = queue.Queue()
        self.opened = threading.Event()
        self.client = client
        threading.Thread(target=self._read, daemon=True).start()
        assert self.opened.wait(10)

    def _read(self) -> None:
        try:
            with self.client.stream("GET", "/api/events", timeout=None) as response:
                assert response.headers["content-type"].startswith("text/event-stream")
                for line in response.iter_lines():
                    if line.startswith("retry:"):
                        self.opened.set()
                    if line.startswith("data: "):
                        self.events.put(json.loads(line[6:]))
        except httpx.TransportError:
            pass  # the server stopped at the end of the test

    def until_last(self) -> list[dict[str, Any]]:
        got: list[dict[str, Any]] = []
        while not got or got[-1]["action"] != LAST:
            got.append(self.events.get(timeout=10))
        return got


def test_each_person_gets_his_own_events(url: str) -> None:
    """Accounts are the admin's: the others' streams stay silent."""
    root, boss, anna = (_client(url, n) for n in ("root", "boss", "anna"))
    streams = {"root": Stream(root), "boss": Stream(boss), "anna": Stream(anna)}
    time.sleep(0.3)  # subscribed before the first change

    made = root.post(
        "/api/users",
        json={
            "login": "ivan",
            "password": PASSWORD,
            "last_name": "Бондар",
            "first_name": "Іван",
            "rank": "лейтенант",
        },
    )
    assert made.status_code == 201, made.text
    root.patch(
        f"/api/users/{made.json()['id']}",
        json={"last_name": "Бондар", "first_name": "Іван", "role": "chief", "rank": "лейтенант"},
    )

    got = streams["root"].until_last()
    assert [(e["action"], e["own"]) for e in got] == [
        ("user_created", True),
        ("user_changed", True),
    ]
    assert all("details" not in e for e in got)
    assert streams["boss"].events.empty() and streams["anna"].events.empty()


def test_the_stream_needs_a_session(url: str) -> None:
    assert httpx.get(f"{url}/api/events").status_code == 401


def test_a_closed_session_leaves_its_tab_at_once(url: str) -> None:
    """«Завершити» (1.6.2): the closed browser gets «session_ended» in a second, not at the next
    heartbeat; the other browser of the same person and other people stay signed in."""
    root, anna_pc, anna_phone = _client(url, "root"), _client(url, "anna"), _client(url, "anna")
    pc, phone = Stream(anna_pc), Stream(anna_phone)
    time.sleep(0.3)
    anna_id = next(u["id"] for u in root.get("/api/users").json() if u["login"] == "anna")
    sessions = root.get(f"/api/users/{anna_id}/sessions").json()
    assert len(sessions) == 2
    newest = sessions[0]["id"]  # the phone signed in last
    started = time.monotonic()
    assert root.delete(f"/api/users/{anna_id}/sessions/{newest}").status_code == 204

    assert phone.events.get(timeout=5) == {"action": "session_ended"}
    assert time.monotonic() - started < 5  # the heartbeat is 25 s: this came from the event
    assert anna_phone.get("/api/me").status_code == 401
    assert anna_pc.get("/api/me").status_code == 200
    assert pc.events.empty()  # session_closed is the admin's event; the PC tab saw nothing


def test_signing_out_leaves_every_tab_of_that_browser_at_once(url: str) -> None:
    """first-trial.md, rule 15: «Вийти» in one tab; the other must not go on showing documents."""
    pc, phone = _client(url, "anna"), _client(url, "anna")
    tab, other = Stream(pc), Stream(phone)
    time.sleep(0.3)
    assert httpx.post(f"{url}/api/logout", cookies=dict(pc.cookies)).status_code == 204
    assert tab.events.get(timeout=5) == {"action": "session_ended"}
    assert phone.get("/api/me").status_code == 200 and other.events.empty()
