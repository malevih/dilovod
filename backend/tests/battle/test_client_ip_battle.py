"""Who connected: the IP in the audit log, through the same chain as on the server.

Server: browser -> Windows -> Docker Desktop (NAT) -> Caddy -> uvicorn --proxy-headers.
Docker Desktop on Windows hides the browser's address: Caddy sees the gateway of the
Docker network (172.18.0.1 on 03.11) and passes it on in X-Forwarded-For.
Since 1.6.3 the relay in front of Docker gives Caddy the real address (ADR-0035);
CI's smoke test runs that whole chain with the images.
"""

from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import time
import urllib.request
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from dilovod.api.app import create_app
from dilovod.application.auth import Auth
from dilovod.domain.audit import SYSTEM, AuditAction, Role
from dilovod.infrastructure.db.accounts import Accounts
from dilovod.infrastructure.db.session import transaction

from .battle_kit import PASSWORD

DOCKER_GATEWAY = "172.18.0.1"


def _ips(sessions: sessionmaker[Session], action: AuditAction) -> list[str | None]:
    with transaction(sessions) as session:
        return [e.event.ip for e in Accounts(session).audit_log() if e.event.action is action]


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


@pytest.fixture
def uvicorn_url(committing_sessions: sessionmaker[Session], tmp_path: Path) -> Iterator[str]:
    """The API started exactly as in the image (Dockerfile CMD), on a free port."""
    Auth(committing_sessions).create_user("admin", PASSWORD, SYSTEM, Role.ADMIN)
    port = _free_port()
    env = {
        **os.environ,
        "DATABASE_URL": os.environ["TEST_DATABASE_URL"],
        "SECURE_COOKIES": "false",
        "LOG_DIR": str(tmp_path / "logs"),
        "UNKNOWN_IPS": DOCKER_GATEWAY,  # in the container it is found in /proc/net/route
    }
    server = subprocess.Popen(  # noqa: S603 (our own command)
        [
            sys.executable,
            "-m",
            "uvicorn",
            "--factory",
            "dilovod.api.app:create_app",
            "--port",
            str(port),
            "--proxy-headers",
            "--forwarded-allow-ips=*",
        ],
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    url = f"http://127.0.0.1:{port}"
    try:
        for _ in range(100):
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                    break
            except OSError:
                time.sleep(0.1)
        yield url
    finally:
        server.terminate()
        server.wait(timeout=10)


def _login_via_caddy(url: str, forwarded_for: str) -> int:
    """POST /api/login with the header Caddy adds; standard library only."""
    request = urllib.request.Request(  # noqa: S310 (local test server)
        f"{url}/api/login",
        data=json.dumps({"login": "admin", "password": PASSWORD}).encode(),
        headers={"Content-Type": "application/json", "X-Forwarded-For": forwarded_for},
    )
    with urllib.request.urlopen(request, timeout=10) as response:  # noqa: S310
        return int(response.status)


def test_real_uvicorn_takes_the_ip_caddy_forwards(
    uvicorn_url: str, committing_sessions: sessionmaker[Session]
) -> None:
    """The chain inside dilovod works: what Caddy sees is what the log gets."""
    assert _login_via_caddy(uvicorn_url, "10.20.30.40") == 200
    assert _ips(committing_sessions, AuditAction.LOGIN_OK) == ["10.20.30.40"]


def test_docker_gateway_is_not_shown_as_the_person_s_ip(
    uvicorn_url: str, committing_sessions: sessionmaker[Session]
) -> None:
    """On Docker Desktop every visit comes from the gateway: that is no one's address."""
    assert _login_via_caddy(uvicorn_url, DOCKER_GATEWAY) == 200
    assert _ips(committing_sessions, AuditAction.LOGIN_OK) == [None]


def test_failed_logins_are_logged_with_the_login_tried(
    committing_sessions: sessionmaker[Session], tmp_path: Path
) -> None:
    from .battle_kit import settings_for

    Auth(committing_sessions).create_user("admin", PASSWORD, SYSTEM, Role.ADMIN)
    with TestClient(create_app(settings_for(tmp_path)), client=("10.0.0.7", 5000)) as client:
        for _ in range(3):
            client.post("/api/login", json={"login": "admin", "password": "wrong"})
    assert _ips(committing_sessions, AuditAction.LOGIN_FAILED) == ["10.0.0.7"] * 3


def test_the_default_gateway_is_read_from_the_route_table(tmp_path: Path) -> None:
    from dilovod.infrastructure.network import default_gateways

    routes = tmp_path / "route"
    routes.write_text(
        "Iface\tDestination\tGateway\tFlags\n"
        "eth0\t00000000\t010012AC\t0003\n"  # default via 172.18.0.1
        "eth0\t000012AC\t00000000\t0001\n"
    )
    assert default_gateways(routes) == {"172.18.0.1"}


@pytest.mark.parametrize(
    ("given", "kept"),
    [
        ("10.0.5.23", "10.0.5.23"),
        ("fe80::1", "fe80::1"),
        ("2001:DB8::1", "2001:db8::1"),  # one spelling for the same address
        (" 10.0.5.23 ", "10.0.5.23"),
        (DOCKER_GATEWAY, None),
        ("", None),
        ("unknown", None),
        ("10.0.5.23'; DROP TABLE audit_log; --", None),
        ("10.0.5.23, 10.0.5.24", None),
        ("999.1.1.1", None),
    ],
)
def test_only_an_ip_address_reaches_the_audit_log(
    given: str, kept: str | None, monkeypatch: pytest.MonkeyPatch
) -> None:
    from dilovod.infrastructure import network

    monkeypatch.setenv("UNKNOWN_IPS", DOCKER_GATEWAY)
    network.not_a_person.cache_clear()
    try:
        assert network.person_ip(given) == kept
    finally:
        network.not_a_person.cache_clear()
