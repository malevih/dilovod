"""Довідники through the API (ADR-0008): everyone reads the active values, only the admin
changes them; duplicates are refused whatever the case; numbers sort as numbers."""

from __future__ import annotations

import os
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from dilovod.api.app import create_app
from dilovod.api.settings import Settings
from dilovod.application.auth import Auth
from dilovod.application.dictionaries import DictionaryBook
from dilovod.domain.audit import SYSTEM, Role
from dilovod.domain.dictionaries import Kind

PASSWORD = "correct horse battery"  # noqa: S105 (test users)


@pytest.fixture
def people(committing_sessions: sessionmaker[Session]) -> Iterator[dict[str, TestClient]]:
    auth = Auth(committing_sessions)
    auth.create_user("root", PASSWORD, SYSTEM, Role.ADMIN)
    auth.create_user("anna", PASSWORD, SYSTEM, Role.USER, "Шевченко", "Анна")
    settings = Settings(database_url=os.environ["TEST_DATABASE_URL"], secure_cookies=False)
    clients = {}
    for login in ("root", "anna"):
        client = TestClient(create_app(settings))
        assert client.post("/api/login", json={"login": login, "password": PASSWORD}).is_success
        clients[login] = client
    yield clients


def _add(client: TestClient, kind: str, name: str) -> int:
    made = client.post("/api/dictionaries", json={"kind": kind, "name": name})
    assert made.status_code == 201, made.text
    return int(made.json()["id"])


def test_admin_adds_everyone_reads(people: dict[str, TestClient]) -> None:
    root, anna = people["root"], people["anna"]
    _add(root, "resolution", "  До виконання  ")
    [item] = [i for i in anna.get("/api/dictionaries").json() if i["kind"] == "resolution"]
    assert (item["kind"], item["name"], item["active"]) == ("resolution", "До виконання", True)
    refused = anna.post("/api/dictionaries", json={"kind": "resolution", "name": "Доповісти"})
    assert refused.status_code == 403


def test_the_same_name_in_another_case_is_taken(people: dict[str, TestClient]) -> None:
    root = people["root"]
    _add(root, "resolution", "Доповісти")
    again = root.post("/api/dictionaries", json={"kind": "resolution", "name": "доповісти"})
    assert again.status_code == 400 and "вже є" in again.json()["detail"]
    _add(root, "result", "Доповісти")  # another list: allowed


def test_numbers_inside_names_sort_as_numbers(people: dict[str, TestClient]) -> None:
    root = people["root"]
    for name in ("Пункт 11", "пункт 1", "Пункт 2"):
        _add(root, "result", name)
    names = [i["name"] for i in root.get("/api/dictionaries").json()]
    assert names == ["пункт 1", "Пункт 2", "Пункт 11"]


def test_switched_off_values_stay_for_the_admin_only(people: dict[str, TestClient]) -> None:
    root, anna = people["root"], people["anna"]
    item = _add(root, "classification", "ДСК")
    off = root.patch(f"/api/dictionaries/{item}", json={"active": False})
    assert off.json()["active"] is False
    assert anna.get("/api/dictionaries").json() == []
    assert anna.get("/api/dictionaries?all=true").json() == []  # «all» is the admin's
    assert [i["active"] for i in root.get("/api/dictionaries?all=true").json()] == [False]
    assert root.patch(f"/api/dictionaries/{item}", json={"active": True}).json()["active"]


def test_rename_and_audit(people: dict[str, TestClient]) -> None:
    root = people["root"]
    item = _add(root, "resolution", "Доповісти")
    renamed = root.patch(f"/api/dictionaries/{item}", json={"name": "Доповісти до 10:00"})
    assert renamed.json()["name"] == "Доповісти до 10:00"
    taken = _add(root, "resolution", "До виконання")
    clash = root.patch(f"/api/dictionaries/{taken}", json={"name": "доповісти до 10:00"})
    assert clash.status_code == 400
    assert root.patch("/api/dictionaries/99999", json={"name": "x"}).status_code == 404
    details = [e["details"] for e in root.get("/api/audit").json()]
    assert "Типові резолюції: Доповісти → Доповісти до 10:00" in details


def test_kinds_have_labels(people: dict[str, TestClient]) -> None:
    kinds = people["anna"].get("/api/dictionaries/kinds").json()
    assert {k["kind"] for k in kinds} == {k.value for k in Kind}


def test_seed_adds_only_what_is_missing(committing_sessions: sessionmaker[Session]) -> None:
    book = DictionaryBook(committing_sessions)
    values = {Kind.RESULT: ["Відпрацьовано", "Враховано"], Kind.CLASSIFICATION: ["Без грифу"]}
    assert book.seed(values, SYSTEM) == 3
    assert book.seed({Kind.RESULT: ["відпрацьовано", "Створено документ"]}, SYSTEM) == 1
