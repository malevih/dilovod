"""The nine examples of docs/contracts/two-chiefs.md, through the API as real people."""

from __future__ import annotations

import os
import threading
import time
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session, sessionmaker

from dilovod.api.app import create_app
from dilovod.api.settings import Settings
from dilovod.application.auth import Auth
from dilovod.domain.audit import SYSTEM, Role
from dilovod.infrastructure.db.models import DocumentAddresseeRow, DocumentRow
from dilovod.infrastructure.db.session import make_engine

PASSWORD = "correct horse battery"  # noqa: S105 (test users)
PEOPLE = {
    "bondar": (Role.SUPERCHIEF, "Бондар"),
    "honchar": (Role.ADMIN, "Гончар"),
    "melnyk": (Role.CHIEF, "Мельник"),
    "shevchenko": (Role.CHIEF, "Шевченко"),
    "lysenko": (Role.CHIEF, "Лисенко"),  # not in the розпис
    "koval": (Role.USER, "Коваль"),
    "tkach": (Role.USER, "Ткач"),
}


@dataclass
class Office:
    clients: dict[str, TestClient]
    ids: dict[str, int]
    sessions: sessionmaker[Session]

    def document(self, *addressees: str, executor: str | None = None) -> int:
        """Registration is the next contract: the row is put in directly."""
        with self.sessions.begin() as session:
            row = DocumentRow(
                number="214",
                doc_date=date(2026, 12, 28),
                super_deadline=date(2027, 1, 27),
                executor_id=self.ids[executor] if executor else None,
                addressees=[
                    DocumentAddresseeRow(user_id=self.ids[a], as_chief=PEOPLE[a][0] is Role.CHIEF)
                    for a in addressees
                ],
            )
            session.add(row)
            session.flush()
            return row.id

    def ask(self, who: str, document: int, action: str, **body: Any) -> Response:
        url = f"/api/documents/{document}"
        if "executor" in body:
            body["executor_id"] = self.ids[body.pop("executor")]
        if action == "fill":
            form = {"classification_id": None, "summary": "", "copy_number": "", "sheets": None}
            return self.clients[who].put(f"{url}/fields", json=form | body)
        return self.clients[who].post(f"{url}/{action}", json=body)

    def do(self, who: str, document: int, action: str, **body: Any) -> dict[str, Any]:
        response = self.ask(who, document, action, **body)
        assert response.status_code == 200, response.text
        return dict(response.json())

    def see(self, who: str, document: int) -> Response:
        return self.clients[who].get(f"/api/documents/{document}")

    def journal(self) -> list[tuple[str, str, str]]:
        """Oldest first: who, what, details."""
        rows = self.clients["honchar"].get("/api/audit").json()
        return [
            (r["login"], r["action"], r["details"])
            for r in reversed(rows)
            if r["object"].startswith("document:")
        ]


@pytest.fixture
def office(committing_sessions: sessionmaker[Session]) -> Iterator[Office]:
    auth = Auth(committing_sessions)
    settings = Settings(database_url=os.environ["TEST_DATABASE_URL"], secure_cookies=False)
    app = create_app(settings)
    clients, ids = {}, {}
    for login, (role, last_name) in PEOPLE.items():
        auth.create_user(login, PASSWORD, SYSTEM, role, last_name, "А")
        client = TestClient(app)
        signed_in = client.post("/api/login", json={"login": login, "password": PASSWORD})
        clients[login], ids[login] = client, signed_in.json()["id"]
    yield Office(clients, ids, committing_sessions)


def test_1_the_usual_way(office: Office) -> None:
    doc = office.document("melnyk", "shevchenko")
    office.do("melnyk", doc, "assign", executor="koval", dept_deadline="2027-01-20")
    filled = office.do("koval", doc, "fill", summary="Лист", copy_number="1", sheets=3)
    assert (filled["summary"], filled["copy_number"], filled["sheets"]) == ("Лист", "1", 3)
    done = office.do("koval", doc, "complete")
    assert (done["state_label"], done["chief"]["name"]) == ("На перевірці", "Мельник А.")
    assert done["done_at"] and done["dept_deadline"] == "2027-01-20"
    assert office.see("shevchenko", doc).status_code == 200
    assert office.ask("shevchenko", doc, "approve").status_code == 403
    assert office.do("melnyk", doc, "approve")["state_label"] == "Закрито"
    assert office.journal() == [
        ("melnyk", "document_assigned", "№ 214: Коваль А., строк відділу 20.01.2027"),
        ("koval", "document_filled", "№ 214: стислий зміст, № примірника, аркуші"),
        ("koval", "document_completed", "№ 214: На перевірці"),
        ("melnyk", "document_approved", "№ 214"),
    ]


def test_2_both_chiefs_at_once(office: Office) -> None:
    """Two real database sessions: Шевченко presses while Мельник's choice is being saved."""
    doc = office.document("melnyk", "shevchenko")
    answers: list[Response] = []
    late = threading.Thread(
        target=lambda: answers.append(office.ask("shevchenko", doc, "assign", executor="tkach"))
    )
    with office.sessions.begin() as session:
        row = session.get_one(DocumentRow, doc, with_for_update=True)
        late.start()
        _wait_until_blocked(office)
        row.chief_id, row.executor_id = office.ids["melnyk"], office.ids["koval"]
    late.join(10)
    [refused] = answers
    assert refused.status_code == 409
    assert refused.json()["detail"] == "Виконавця вже призначив Мельник А."
    assert office.see("melnyk", doc).json()["executor"]["name"] == "Коваль А."


def _wait_until_blocked(office: Office) -> None:
    waiting = text(
        "SELECT count(*) FROM pg_stat_activity "
        "WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    for _ in range(100):
        with office.sessions() as session:
            if session.scalar(waiting):
                return
        time.sleep(0.05)
    pytest.fail("the second request did not wait for the lock")


def test_3_a_chief_does_it_himself(office: Office) -> None:
    doc = office.document("melnyk", "shevchenko")
    office.do("shevchenko", doc, "assign", executor="shevchenko")
    refused = office.ask("shevchenko", doc, "complete")
    assert refused.status_code == 400 and "стислий зміст" in refused.json()["detail"]
    office.do("shevchenko", doc, "fill", summary="Лист")
    assert office.do("shevchenko", doc, "complete")["state_label"] == "Закрито"


def test_4_nobody_there_before_an_executor_is_named(office: Office) -> None:
    doc = office.document("melnyk", "shevchenko")
    assert office.do("bondar", doc, "assign", executor="tkach")["chief"] is None
    office.do("tkach", doc, "fill", summary="Лист")
    office.do("tkach", doc, "complete")
    assert office.do("shevchenko", doc, "approve")["state_label"] == "Закрито"


def test_5_the_executor_falls_ill(office: Office) -> None:
    doc = office.document("melnyk", "shevchenko")
    office.do("melnyk", doc, "assign", executor="koval")
    office.do("koval", doc, "fill", summary="Лист")
    changed = office.do("bondar", doc, "reassign", executor="tkach")
    assert (changed["summary"], changed["chief"]["name"]) == ("Лист", "Мельник А.")
    assert office.see("koval", doc).status_code == 404
    assert office.ask("koval", doc, "complete").status_code == 404
    assert office.journal()[-1] == ("bondar", "document_reassigned", "№ 214: Коваль А. → Ткач А.")
    office.do("tkach", doc, "complete")
    office.do("melnyk", doc, "approve")


def test_6_handed_to_the_other_chief(office: Office) -> None:
    doc = office.document("melnyk", "shevchenko")
    office.do("melnyk", doc, "assign", executor="koval")
    assert office.ask("melnyk", doc, "reassign", executor="shevchenko").status_code == 403
    assert office.ask("bondar", doc, "reassign", executor="lysenko").status_code == 400
    office.do("bondar", doc, "reassign", executor="shevchenko")
    after = office.do("shevchenko", doc, "reassign", executor="tkach", dept_deadline="2027-01-19")
    assert after["dept_deadline"] == "2027-01-19"
    assert (after["chief"]["name"], after["executor"]["name"]) == ("Шевченко А.", "Ткач А.")
    assert office.see("melnyk", doc).status_code == 200
    assert office.ask("melnyk", doc, "reassign", executor="koval").status_code == 403


def test_7_returned(office: Office) -> None:
    doc = office.document("melnyk", "shevchenko")
    office.do("melnyk", doc, "assign", executor="koval")
    office.do("koval", doc, "fill", summary="Лист")
    office.do("koval", doc, "complete")
    assert office.ask("koval", doc, "return", text="передумав").status_code == 403
    assert office.ask("melnyk", doc, "return", text="  ").status_code == 400
    office.do("melnyk", doc, "return", text="Неточний зміст")
    card = office.see("koval", doc).json()
    assert (card["state_label"], card["note"]) == ("В роботі", "Неточний зміст")
    assert card["done_at"] is None


def test_8_closed_by_mistake(office: Office) -> None:
    doc = office.document("melnyk", "shevchenko")
    office.do("melnyk", doc, "assign", executor="koval")
    office.do("koval", doc, "fill", summary="Лист")
    office.do("koval", doc, "complete")
    office.do("melnyk", doc, "approve")
    assert office.ask("shevchenko", doc, "reopen", text="помилка").status_code == 403
    reopened = office.do("honchar", doc, "reopen", text="закрито не той рядок")
    assert (reopened["state_label"], reopened["executor"]["name"]) == ("В роботі", "Коваль А.")
    assert office.journal()[-1] == (
        "honchar",
        "document_reopened",
        "№ 214: закрито не той рядок",
    )


def test_9_straight_to_an_employee(office: Office) -> None:
    doc = office.document("tkach", executor="tkach")
    office.do("tkach", doc, "fill", summary="Лист")
    assert office.do("tkach", doc, "complete")["state_label"] == "На перевірці"
    assert office.see("melnyk", doc).status_code == 404
    assert office.do("bondar", doc, "approve")["state_label"] == "Закрито"


def test_strangers_get_not_found_whatever_they_try(office: Office) -> None:
    doc = office.document("melnyk")
    for who in ("lysenko", "koval"):
        assert office.see(who, doc).status_code == 404
        assert office.ask(who, doc, "assign", executor="koval").status_code == 404
        assert office.ask(who, doc, "fill", summary="x").status_code == 404
        for action in ("complete", "approve"):
            assert office.ask(who, doc, action).status_code == 404
        for action in ("return", "reopen"):
            assert office.ask(who, doc, action, text="x").status_code == 404
    assert office.see("melnyk", doc + 1).status_code == 404
    assert office.journal() == []
    office.clients["melnyk"].cookies.clear()
    assert office.see("melnyk", doc).status_code == 401


def test_the_classification_comes_from_its_own_list(office: Office) -> None:
    def item(kind: str, name: str) -> int:
        made = office.clients["honchar"].post(
            "/api/dictionaries", json={"kind": kind, "name": name}
        )
        return int(made.json()["id"])

    doc = office.document("melnyk")
    office.do("melnyk", doc, "assign", executor="koval")
    good, other = item("classification", "Без грифу"), item("result", "Відпрацьовано")
    for wrong in (other, 999_999):
        assert office.ask("koval", doc, "fill", classification_id=wrong).status_code == 400
    assert office.do("koval", doc, "fill", classification_id=good)["classification_id"] == good
    before = len(office.journal())
    office.do("koval", doc, "fill", classification_id=good)  # the same again: not an action
    assert len(office.journal()) == before


def _sign_in(office: Office, login: str) -> None:
    body = {"login": login, "password": PASSWORD}
    assert office.clients[login].post("/api/login", json=body).is_success


def _role(office: Office, login: str, role: str) -> None:
    body = {"role": role, "last_name": PEOPLE[login][1], "first_name": "А", "rank": "капітан"}
    changed = office.clients["honchar"].patch(f"/api/users/{office.ids[login]}", json=body)
    assert changed.is_success, changed.text


def test_an_employee_made_a_chief_gets_no_rights_from_the_old_rozpys(office: Office) -> None:
    doc = office.document("tkach", executor="tkach")
    office.do("bondar", doc, "reassign", executor="koval")
    assert office.see("tkach", doc).status_code == 404
    _role(office, "tkach", "chief")
    _sign_in(office, "tkach")
    assert office.see("tkach", doc).status_code == 404


def test_a_chief_who_is_no_longer_one_loses_the_document(office: Office) -> None:
    doc = office.document("melnyk", "shevchenko")
    office.do("melnyk", doc, "assign", executor="koval")
    _role(office, "melnyk", "user")
    _sign_in(office, "melnyk")
    assert office.see("melnyk", doc).status_code == 404
    card = office.do("shevchenko", doc, "reassign", executor="tkach")
    assert card["chief"]["name"] == "Шевченко А."
    assert [p["name"] for p in card["addressees"]] == ["Мельник А.", "Шевченко А."]


def test_a_blocked_person_cannot_be_the_executor(office: Office) -> None:
    doc = office.document("melnyk")
    blocked = office.clients["honchar"].post(f"/api/users/{office.ids['koval']}/block")
    assert blocked.is_success, blocked.text
    refused = office.ask("melnyk", doc, "assign", executor="koval")
    assert refused.status_code == 400 and "заблоковано" in refused.json()["detail"]


def test_odd_input_is_refused_not_an_error(office: Office) -> None:
    doc = office.document("melnyk")
    assert office.ask("melnyk", doc, "assign", executor_id=10**12).status_code == 422
    assert office.see("melnyk", 10**12).status_code == 422
    office.do("melnyk", doc, "assign", executor="koval")
    assert office.ask("koval", doc, "fill", sheets=10**12).status_code == 400
    assert office.do("koval", doc, "fill", summary="Ли\0ст")["summary"] == "Лист"


def test_what_people_typed_is_not_in_a_database_error() -> None:
    engine = make_engine(os.environ["TEST_DATABASE_URL"])
    with engine.connect() as connection, pytest.raises(DBAPIError) as failed:
        connection.execute(text("SELECT CAST(:typed AS integer)"), {"typed": "Лист про штат"})
    engine.dispose()
    assert "[SQL parameters hidden" in str(failed.value)
