"""Addresses that are not a person's computer.

On Docker Desktop for Windows every visit reaches Caddy from the gateway of the Docker
network (172.18.0.1 on 03.11): the browser's address is lost in Docker's NAT. Writing the
gateway into the audit log would look like a real IP — it is «—» instead (1.2.2).
Since 1.6.3 dilovod-relay.exe on Windows passes the real address to Caddy in a PROXY
header (ADR-0035); a visit that bypassed it still shows «—».
"""

from __future__ import annotations

import ipaddress
import os
import socket
import struct
from functools import cache
from pathlib import Path

ROUTES = Path("/proc/net/route")


def default_gateways(routes: Path = ROUTES) -> set[str]:
    """Gateways of the default routes of this machine (Linux; empty elsewhere)."""
    try:
        lines = routes.read_text().splitlines()[1:]
    except OSError:
        return set()
    found = set()
    for line in lines:
        parts = line.split()
        if len(parts) > 2 and parts[1] == "00000000" and parts[2] != "00000000":
            found.add(socket.inet_ntoa(struct.pack("<L", int(parts[2], 16))))
    return found


@cache
def not_a_person() -> frozenset[str]:
    """The container's gateways, plus UNKNOWN_IPS from the environment (comma-separated)."""
    extra = {ip.strip() for ip in os.environ.get("UNKNOWN_IPS", "").split(",") if ip.strip()}
    return frozenset(default_gateways() | extra)


def person_ip(ip: str | None) -> str | None:
    """The address as an IP, or None: not given, Docker's own, or not an address at all."""
    if ip is None:
        return None
    try:
        address = str(ipaddress.ip_address(ip.strip()))
    except ValueError:
        return None
    return None if address in not_a_person() else address
