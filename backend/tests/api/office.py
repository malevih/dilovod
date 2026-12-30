"""The people of docs/contracts/prepared-and-cases.md and what they do through the API."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from fastapi.testclient import TestClient
from httpx2 import Response

from dilovod.domain.audit import Role

PASSWORD = "correct horse battery"  # noqa: S105 (test users)
PEOPLE = {
    "bondar": (Role.SUPERCHIEF, "Бондар"),
    "honchar": (Role.ADMIN, "Гончар"),
    "melnyk": (Role.CHIEF, "Мельник"),
    "shevchenko": (Role.CHIEF, "Шевченко"),
    "koval": (Role.USER, "Коваль"),
    "tkach": (Role.USER, "Ткач"),
}


@dataclass
class Office:
    clients: dict[str, TestClient]
    ids: dict[str, int]
    items: dict[str, int]  # довідник values by name

    def ask(self, login: str, method: str, url: str, **body: Any) -> Response:
        client = self.clients[login]
        if method == "get":
            return client.get(url, params=body or None)
        return client.request(method.upper(), url, json=body)

    def ok(self, login: str, method: str, url: str, **body: Any) -> Any:
        response = self.ask(login, method, url, **body)
        assert response.status_code in (200, 201, 204), response.text
        return response.json() if response.content else None

    def register(self, *addressees: str, number: str = "214", who: str = "bondar") -> Response:
        return self.ask(
            who,
            "post",
            "/api/documents",
            number=number,
            doc_date="2026-12-28",
            resolution_id=self.items["До виконання"],
            super_deadline="2027-01-27",
            addressee_ids=[self.ids[a] for a in addressees],
        )

    def prepared(self, who: str, number: str = "412", chief: str = "melnyk") -> Response:
        return self.ask(
            who,
            "post",
            "/api/prepared",
            number=number,
            doc_date="2026-12-29",
            chief_id=self.ids[chief],
            summary="Відповідь",
        )

    def numbers(self, login: str, **params: Any) -> list[str]:
        return [d["number"] for d in self.ok(login, "get", "/api/documents", **params)["rows"]]

    def sees(self, who: str, document: int) -> bool:
        return self.ask(who, "get", f"/api/documents/{document}").status_code == 200

    def journal(self, prefix: str = "") -> list[tuple[str, str, str]]:
        rows = self.ok("honchar", "get", "/api/audit")
        return [
            (r["login"], r["action"], r["details"])
            for r in reversed(rows)
            if r["action"].startswith(prefix) and r["object"].split(":")[0] in ("document", "case")
        ]
