"""docs/contracts/prepared-and-cases.md through the API, as real people."""

from __future__ import annotations

import os
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy.orm import Session, sessionmaker

from dilovod.api.app import create_app
from dilovod.api.settings import Settings
from dilovod.application.auth import Auth
from dilovod.domain.audit import SYSTEM, Role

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

    def ask(self, who: str, method: str, url: str, **body: Any) -> Response:
        client = self.clients[who]
        if method == "get":
            return client.get(url, params=body or None)
        return client.request(method.upper(), url, json=body)

    def ok(self, who: str, method: str, url: str, **body: Any) -> Any:
        response = self.ask(who, method, url, **body)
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

    def numbers(self, who: str, **params: Any) -> list[str]:
        return [d["number"] for d in self.ok(who, "get", "/api/documents", **params)]

    def sees(self, who: str, document: int) -> bool:
        return self.ask(who, "get", f"/api/documents/{document}").status_code == 200

    def journal(self, prefix: str = "") -> list[tuple[str, str, str]]:
        rows = self.ok("honchar", "get", "/api/audit")
        return [
            (r["login"], r["action"], r["details"])
            for r in reversed(rows)
            if r["action"].startswith(prefix) and r["object"].split(":")[0] in ("document", "case")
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
    items = {}
    for kind, name in (
        ("resolution", "До виконання"),
        ("result", "Створено документ"),
        ("result", "Відпрацьовано"),
        ("classification", "ДСК"),
    ):
        made = clients["honchar"].post("/api/dictionaries", json={"kind": kind, "name": name})
        items[name] = made.json()["id"]
    yield Office(clients, ids, items)


def test_1_registered_on_two_chiefs(office: Office) -> None:
    response = office.register("melnyk", "shevchenko")
    assert response.status_code == 201, response.text
    doc = response.json()
    assert (doc["kind"], doc["state_label"], doc["executor"]) == ("incoming", "Без виконавця", None)
    assert doc["resolution_id"] == office.items["До виконання"]
    seen = {who: office.sees(who, doc["id"]) for who in PEOPLE}
    assert seen == {
        "bondar": True,
        "honchar": True,
        "melnyk": True,
        "shevchenko": True,
        "koval": False,
        "tkach": False,
    }
    assert office.journal() == [
        ("bondar", "document_registered", "№ 214: Мельник А., Шевченко А., строк 27.01.2027")
    ]


def test_2_registered_on_one_employee(office: Office) -> None:
    doc = office.register("koval").json()
    assert (doc["state_label"], doc["executor"]["name"]) == ("В роботі", "Коваль А.")
    assert office.numbers("koval", mine=True) == ["214"]


def test_3_what_registration_refuses(office: Office) -> None:
    assert office.register("melnyk", "koval").status_code == 400
    assert office.register("koval", "tkach").status_code == 400
    assert office.register().status_code == 400
    assert office.register("melnyk", who="melnyk").status_code == 403
    early = office.ask(
        "bondar",
        "post",
        "/api/documents",
        number="1",
        doc_date="2026-12-28",
        super_deadline="2026-12-01",
        addressee_ids=[office.ids["melnyk"]],
    )
    assert early.status_code == 400 and "раніше" in early.json()["detail"]
    wrong = office.ask(
        "bondar",
        "post",
        "/api/documents",
        number="1",
        doc_date="2026-12-28",
        resolution_id=office.items["ДСК"],  # a гриф, not a резолюція
        super_deadline="2027-01-01",
        addressee_ids=[office.ids["melnyk"]],
    )
    assert wrong.status_code == 400
    assert office.numbers("bondar") == []


def test_4_a_prepared_one_and_who_sees_it(office: Office) -> None:
    response = office.prepared("koval")
    assert response.status_code == 201, response.text
    doc = response.json()
    assert (doc["number"], doc["kind"], doc["state_label"]) == (
        "13/412",
        "prepared",
        "Підготовлено",
    )
    assert (doc["executor"]["name"], doc["chief"]["name"]) == ("Коваль А.", "Мельник А.")
    seen = {who: office.sees(who, doc["id"]) for who in PEOPLE}
    assert seen == {
        "bondar": True,
        "honchar": True,
        "melnyk": True,
        "shevchenko": False,
        "koval": True,
        "tkach": False,
    }
    again = office.prepared("tkach", number="13/412")
    assert again.status_code == 400 and "уже є" in again.json()["detail"]
    for action in ("complete", "approve"):
        assert (
            office.ask("koval", "post", f"/api/documents/{doc['id']}/{action}").status_code == 409
        )
    by_chief = office.prepared("shevchenko", number="413", chief="melnyk").json()
    assert by_chief["chief"]["name"] == "Шевченко А."  # a начальник is his own
    assert office.prepared("koval", number=" ").status_code == 400
    assert office.prepared("koval", number="414", chief="tkach").status_code == 400
    assert office.prepared("bondar", number="415").status_code == 403


def test_4b_only_the_author_changes_a_prepared_one(office: Office) -> None:
    doc = office.prepared("koval").json()
    url = f"/api/prepared/{doc['id']}"
    form = {"doc_date": "2026-12-30", "chief_id": office.ids["shevchenko"], "summary": "Нова"}
    changed = office.ok("koval", "put", url, **form)
    assert (changed["doc_date"], changed["chief"]["name"]) == ("2026-12-30", "Шевченко А.")
    assert not office.sees("melnyk", doc["id"])  # no longer his начальник
    assert office.ask("tkach", "put", url, **form).status_code == 404
    assert office.ask("shevchenko", "put", url, **form).status_code == 403
    assert office.ok("bondar", "put", url, **form | {"summary": "Від Бондаря"})["summary"]
    assert [a for _, a, _ in office.journal("prepared")] == [
        "prepared_created",
        "prepared_changed",
        "prepared_changed",
    ]


def test_5_the_result_points_to_a_prepared_one(office: Office) -> None:
    doc = office.register("koval", number="215").json()
    mine = office.prepared("koval").json()
    theirs = office.prepared("tkach", number="500").json()
    url = f"/api/documents/{doc['id']}/fields"
    form = {"classification_id": None, "summary": "Лист", "copy_number": "", "sheets": None}
    linked = office.ok(
        "koval",
        "put",
        url,
        **form,
        result_id=office.items["Створено документ"],
        prepared_id=mine["id"],
    )
    assert (linked["result_id"], linked["prepared_id"]) == (
        office.items["Створено документ"],
        mine["id"],
    )
    refused = office.ask("koval", "put", url, **form, prepared_id=theirs["id"])
    assert refused.status_code == 400
    assert office.ask("koval", "put", url, **form, prepared_id=doc["id"]).status_code == 400
    wrong = office.ask("koval", "put", url, **form, result_id=office.items["ДСК"])
    assert wrong.status_code == 400
    assert office.journal()[-1] == (
        "koval",
        "document_filled",
        "№ 215: стислий зміст, результат, підготовлений",
    )


def test_6_filed_into_a_new_case(office: Office) -> None:
    doc = office.register("koval", number="215").json()
    filed = office.ok(
        "koval", "put", f"/api/documents/{doc['id']}/case", number="07-15", title="Рапорти"
    )
    assert filed["filing"]["case_number"] == "07-15"
    assert (filed["filing"]["volume"], filed["filing"]["sheets"]) == (None, "")
    [case] = office.ok("koval", "get", "/api/cases")
    assert (case["responsible"]["name"], case["waiting"]) == ("Коваль А.", 1)
    other = office.register("tkach", number="216").json()
    same = office.ok(
        "tkach", "put", f"/api/documents/{other['id']}/case", number="07-15 ", title=""
    )
    assert same["filing"]["case_id"] == case["id"]  # typed an existing №: that справа
    assert office.ok("tkach", "get", "/api/cases") == []  # filed in, but not his справа
    assert [c["number"] for c in office.ok("tkach", "get", "/api/cases/choices")] == ["07-15"]
    assert [a for _, a, _ in office.journal()][-4:] == [
        "case_created",
        "document_filed",
        "document_registered",
        "document_filed",
    ]


def test_7_a_chief_sees_the_cases_of_his_people(office: Office) -> None:
    doc = office.register("koval", number="215").json()
    office.ok("koval", "put", f"/api/documents/{doc['id']}/case", number="07-15", title="")
    [case] = office.ok("koval", "get", "/api/cases")
    assert office.ask("melnyk", "get", f"/api/cases/{case['id']}").status_code == 404
    office.ok(
        "honchar", "put", f"/api/users/{office.ids['koval']}/chief", chief_id=office.ids["melnyk"]
    )
    card = office.ok("melnyk", "get", f"/api/cases/{case['id']}")
    assert [e["number"] for e in card["entries"]] == ["215"]
    assert office.ask("shevchenko", "get", f"/api/cases/{case['id']}").status_code == 404
    assert office.ok("bondar", "get", "/api/cases")[0]["id"] == case["id"]


def test_8_the_responsible_one_fills_the_volume(office: Office) -> None:
    doc = office.register("koval", number="215").json()
    office.ok("koval", "put", f"/api/documents/{doc['id']}/case", number="07-15", title="")
    url = f"/api/documents/{doc['id']}/filing"
    assert office.ask("tkach", "put", url, volume=2, sheets="14–15").status_code == 404
    office.ok("koval", "put", url, volume=2, sheets="14–15")
    [case] = office.ok("koval", "get", "/api/cases")
    assert case["waiting"] == 0
    office.ok("bondar", "put", url, volume=2, sheets="14–15", location="destroyed")
    card = office.ok("koval", "get", f"/api/cases/{case['id']}")
    assert card["entries"][0]["location_label"] == "Знищено"
    assert office.ask("koval", "put", url, volume=0, sheets="1").status_code == 400
    assert office.journal()[-1][2] == "№ 215, справа № 07-15: том 2, аркуші 14–15, знищено"


def test_filing_only_while_in_work_and_only_by_the_executor(office: Office) -> None:
    doc = office.register("melnyk", number="217").json()
    url = f"/api/documents/{doc['id']}/case"
    assert office.ask("melnyk", "put", url, number="07-16", title="").status_code == 403
    assert office.ok("bondar", "get", "/api/cases/choices") == []  # nothing was started
    office.ok(
        "melnyk", "post", f"/api/documents/{doc['id']}/assign", executor_id=office.ids["melnyk"]
    )
    office.ok(
        "melnyk",
        "put",
        f"/api/documents/{doc['id']}/fields",
        classification_id=None,
        summary="Лист",
        copy_number="",
        sheets=None,
    )
    office.ok("melnyk", "post", f"/api/documents/{doc['id']}/complete")  # closed at once
    assert office.ask("melnyk", "put", url, number="07-16", title="").status_code == 400


def test_another_case_starts_the_volume_again(office: Office) -> None:
    doc = office.register("koval", number="215").json()
    office.ok("koval", "put", f"/api/documents/{doc['id']}/case", number="07-15", title="")
    office.ok("koval", "put", f"/api/documents/{doc['id']}/filing", volume=1, sheets="3")
    moved = office.ok("koval", "put", f"/api/documents/{doc['id']}/case", number="07-16", title="")
    assert (moved["filing"]["case_number"], moved["filing"]["volume"]) == ("07-16", None)


def test_only_the_superchief_changes_the_responsible(office: Office) -> None:
    doc = office.register("koval", number="215").json()
    office.ok("koval", "put", f"/api/documents/{doc['id']}/case", number="07-15", title="")
    [case] = office.ok("koval", "get", "/api/cases")
    url = f"/api/cases/{case['id']}/responsible"
    assert office.ask("koval", "put", url, user_id=office.ids["tkach"]).status_code == 403
    assert office.ok("bondar", "put", url, user_id=office.ids["tkach"])["responsible"]["name"] == (
        "Ткач А."
    )
    assert office.ok("koval", "get", "/api/cases") == []
    assert office.journal()[-1] == ("bondar", "case_changed", "№ 07-15: Коваль А. → Ткач А.")


def test_lists_and_search(office: Office) -> None:
    office.register("melnyk", "shevchenko", number="214")
    office.ask(
        "bondar",
        "post",
        "/api/documents",
        number="99",
        doc_date="2026-12-29",
        super_deadline="2027-01-30",
        addressee_ids=[office.ids["shevchenko"]],
    )
    office.prepared("koval")
    assert office.numbers("bondar") == ["13/412", "99", "214"]
    assert office.numbers("melnyk") == ["13/412", "214"]
    assert office.numbers("shevchenko") == ["99", "214"]
    assert office.numbers("koval") == ["13/412"]
    assert office.numbers("bondar", q="41") == ["13/412"]
    assert office.numbers("bondar", q="відпов") == ["13/412"]  # стислий зміст, any case
    assert office.numbers("bondar", q="%") == []


def test_people_to_pick(office: Office) -> None:
    names = {p["name"] for p in office.ok("koval", "get", "/api/people")}
    assert "Гончар А." not in names and {"Бондар А.", "Мельник А.", "Ткач А."} <= names
    office.ok("honchar", "post", f"/api/users/{office.ids['tkach']}/block")
    assert "Ткач А." not in {p["name"] for p in office.ok("koval", "get", "/api/people")}


def test_whose_chief(office: Office) -> None:
    url = f"/api/users/{office.ids['koval']}/chief"
    assert office.ask("honchar", "put", url, chief_id=office.ids["tkach"]).status_code == 400
    assert office.ask("bondar", "put", url, chief_id=office.ids["melnyk"]).status_code == 403
    assert (
        office.ok("honchar", "put", url, chief_id=office.ids["melnyk"])["chief_id"]
        == (office.ids["melnyk"])
    )
    assert office.ok("honchar", "put", url, chief_id=None)["chief_id"] is None
