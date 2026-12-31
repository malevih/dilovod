"""What the first trial by hand found missing (docs/contracts/first-trial.md)."""

from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from httpx2 import Response
from office import Office
from sqlalchemy import Engine, text
from test_redesign_api import TODAY, _register, _titles

from dilovod.api.server import read_status
from dilovod.infrastructure.db.documents import Documents


def _day(days: int) -> str:
    return (TODAY + timedelta(days=days)).isoformat()


def _move(office: Office, who: str, doc: int, days: int) -> int:
    return office.ask(who, "put", f"/api/documents/{doc}/deadline", deadline=_day(days)).status_code


def test_the_superchief_moves_the_deadline_and_the_executor_hears_of_it(office: Office) -> None:
    doc = _register(office, "koval", number="1", due=3)
    moved = office.ok("bondar", "put", f"/api/documents/{doc}/deadline", deadline=_day(9))
    assert moved["super_deadline"] == _day(9)
    assert moved["executor"]["name"].startswith("Коваль")  # nothing else moves
    assert any(t.startswith("Новий строк") for t in _titles(office, "koval"))
    back = office.ok("bondar", "post", f"/api/documents/{doc}/undo", action="document_deadline")
    assert back["super_deadline"] == _day(3)
    assert not any(t.startswith("Новий строк") for t in _titles(office, "koval"))


def test_the_chief_moves_only_the_departments_deadline(office: Office) -> None:
    doc = _register(office, "melnyk", number="1", due=9)
    koval = office.ids["koval"]
    office.ok("melnyk", "post", f"/api/documents/{doc}/assign", executor_id=koval)
    moved = office.ok("melnyk", "put", f"/api/documents/{doc}/deadline", deadline=_day(4))
    assert (moved["super_deadline"], moved["dept_deadline"]) == (_day(9), _day(4))
    assert _move(office, "melnyk", doc, 10) == 400  # later than the суперначальник's
    assert _move(office, "koval", doc, 5) == 403
    # a shorter general deadline takes the later department's one along
    short = office.ok("bondar", "put", f"/api/documents/{doc}/deadline", deadline=_day(2))
    assert (short["super_deadline"], short["dept_deadline"]) == (_day(2), None)


def test_a_deadline_is_not_moved_to_the_past_nor_on_a_closed_one(
    office: Office, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(Documents, "today", lambda _: TODAY)
    doc = _register(office, "koval", number="1", due=3)
    assert _move(office, "bondar", doc, -1) == 400
    assert _move(office, "bondar", doc, 0) == 200  # today is fine
    office.ok("koval", "put", f"/api/documents/{doc}/fields", summary="Лист")
    office.ok("koval", "post", f"/api/documents/{doc}/complete")
    office.ok("bondar", "post", f"/api/documents/{doc}/approve")
    assert _move(office, "bondar", doc, 5) == 409


def test_the_registry_of_several_people(office: Office) -> None:
    for i, who in enumerate(("koval", "tkach", "melnyk")):
        _register(office, who, number=str(i))
    ids = [office.ids[w] for w in ("koval", "tkach")]
    url = "/api/documents?" + "&".join(f"who={i}" for i in ids)
    assert office.ok("bondar", "get", url)["counts"]["all"] == 2


def test_the_server_state_is_the_admins(office: Office) -> None:
    seen = office.ok("honchar", "get", "/api/server")
    assert seen["database_bytes"] > 0
    assert seen["panel"] is None
    assert office.ask("bondar", "get", "/api/server").status_code == 403


@pytest.mark.parametrize("content", ["", "{", '{"backups": 1}'])
def test_a_broken_status_file_is_no_data(tmp_path: Path, content: str) -> None:
    file = tmp_path / "status.json"
    file.write_text(content)
    assert read_status(file) is None
    assert read_status(tmp_path / "none.json") is None
    now = datetime.now(UTC).isoformat()
    file.write_text("\ufeff" + json.dumps({"updated_at": now, "backups": 4}), encoding="utf-8")
    status = read_status(file)
    assert status is not None and status.backups == 4


def test_the_four_grades_are_there_from_the_start_and_only_once(engine: Engine) -> None:
    """Rule 10; one the office already had, in another case, is not doubled."""
    with engine.connect() as connection:
        config = Config(str(Path(__file__).parents[2] / "alembic.ini"))
        config.attributes["connection"] = connection
        connection.execute(text("DELETE FROM dictionary_items"))
        connection.execute(
            text("INSERT INTO dictionary_items (kind, name) VALUES ('classification', 'дск')")
        )
        command.downgrade(config, "c41f0a7d2b68")
        command.upgrade(config, "head")
        found = connection.scalars(
            text("SELECT name FROM dictionary_items WHERE kind = 'classification' ORDER BY name")
        ).all()
        connection.execute(text("DELETE FROM dictionary_items"))
        connection.commit()
    assert found == ["дск", "Не таємно", "Таємно", "Цілком таємно"]


def test_what_the_database_cannot_hold_is_refused_not_an_error(office: Office) -> None:
    assert office.ask("koval", "post", "/api/proposals", text="a\0b").status_code == 400
    assert office.ask("koval", "get", "/api/documents", q="\0").status_code == 400
    assert office.ask("honchar", "patch", f"/api/dictionaries/{2**31}", name="x").status_code == 400
    assert office.ok("honchar", "get", "/api/errors") == []


def test_a_number_is_once_a_year_in_the_journal(office: Office) -> None:
    """Rule 17: the journal gives each incoming its own №, from 1 every January."""

    def register(number: str, day: str) -> Response:
        return office.ask(
            "bondar",
            "post",
            "/api/documents",
            number=number,
            doc_date=day,
            super_deadline="2027-06-01",
            addressee_ids=[office.ids["koval"]],
        )

    first = register("12-А", "2026-12-28")
    assert first.status_code == 201
    again = register(" 12-а ", "2026-12-30")
    assert again.status_code == 409
    assert "№ 12-А уже є" in again.json()["detail"] and "28.12.2026" in again.json()["detail"]
    assert register("12-А", "2027-01-02").status_code == 201  # a new year, a new journal
    # «Скасувати» gives the number back
    undone = f"/api/documents/{first.json()['id']}/undo"
    office.ok("bondar", "post", undone, action="document_registered")
    assert register("12-А", "2026-12-30").status_code == 201


def test_a_number_pressed_twice_at_once_is_registered_once(office: Office) -> None:
    with ThreadPoolExecutor(4) as pool:
        codes = list(pool.map(lambda _: office.register("koval", number="7").status_code, range(4)))
    assert sorted(codes) == [201, 409, 409, 409]
