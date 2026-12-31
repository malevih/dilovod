"""docs/contracts/redesign.md: who sees what, «ред.», pages, the numbers of the tabs, the bell."""

from __future__ import annotations

from datetime import datetime, timedelta
from io import BytesIO
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from httpx2 import Response
from office import Office
from openpyxl import load_workbook
from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

from dilovod.infrastructure.db.bell import Bell
from dilovod.infrastructure.db.documents import Documents

TODAY = datetime.now(ZoneInfo("Europe/Kyiv")).date()  # the office's day, wherever the tests run


def _register(office: Office, *people: str, number: str = "214", due: int = 30, **more: Any) -> int:
    """Registered by the суперначальник, due in ``due`` days (negative: already overdue)."""
    deadline = TODAY + timedelta(days=due)
    made = office.ok(
        "bondar",
        "post",
        "/api/documents",
        number=number,
        doc_date=(deadline - timedelta(days=60)).isoformat(),
        super_deadline=deadline.isoformat(),
        addressee_ids=[office.ids[p] for p in people],
        **more,
    )
    return int(made["id"])


def _chief_of(office: Office, who: str, chief: str) -> None:
    url = f"/api/users/{office.ids[who]}/chief"
    office.ok("honchar", "put", url, chief_id=office.ids[chief])


def _titles(office: Office, who: str) -> list[str]:
    return [x["title"] for x in office.ok(who, "get", "/api/notifications")["lines"]]


def _counts(office: Office, who: str, **params: Any) -> dict[str, int]:
    counts: dict[str, int] = office.ok(who, "get", "/api/documents", **params)["counts"]
    return counts


def test_1_one_executor(office: Office) -> None:
    for people in (("koval", "tkach"), ("melnyk", "koval", "tkach")):
        assert office.register(*people).status_code == 400


def test_2_a_chief_sees_his_department_and_nobody_elses(office: Office) -> None:
    _chief_of(office, "koval", "melnyk")
    direct = _register(office, "koval", number="1")  # past Мельник, but to his man
    other = _register(office, "tkach", number="2")
    office.prepared("koval", chief="shevchenko")
    assert office.sees("melnyk", direct)
    assert not office.sees("melnyk", other)
    assert not office.sees("shevchenko", direct)
    assert set(office.numbers("melnyk")) == {"1", "13/412"}
    assert [d["id"] for d in office.ok("melnyk", "get", "/api/desk")] == [direct]
    assert set(office.numbers("bondar")) == {"1", "2", "13/412"}
    # he looks; it was not given to him to lead
    tkach = office.ids["tkach"]
    url = f"/api/documents/{direct}/reassign"
    assert office.ask("melnyk", "post", url, executor_id=tkach).status_code == 403


def test_3_only_the_changed_field_is_saved(office: Office) -> None:
    doc = _register(office, "koval")
    url = f"/api/documents/{doc}/fields"
    office.ok("koval", "put", url, summary="Лист")
    after = office.ok("koval", "put", url, sheets=4)
    assert (after["summary"], after["sheets"]) == ("Лист", 4)
    assert office.ok("koval", "put", url, sheets=None)["sheets"] is None  # emptied, not skipped


def test_4_red_is_shown_only_when_somebody_else_changed_the_text(office: Office) -> None:
    doc = _register(office, "koval", summary="Запит")
    url = f"/api/documents/{doc}/fields"
    assert office.ok("koval", "get", f"/api/documents/{doc}")["summary_editor"] is None
    after = office.ok("koval", "put", url, summary="Запит міністерства")
    assert after["summary_editor"]["name"] == "Коваль А."
    assert office.ok("koval", "put", url, sheets=2)["summary_editor"]["name"] == "Коваль А."
    history = office.ok("koval", "get", f"/api/documents/{doc}/history")
    assert [h["name"] for h in history] == ["Коваль А.", "Коваль А.", "Бондар А."]
    assert office.ask("shevchenko", "get", f"/api/documents/{doc}/history").status_code == 404


def test_8_every_document_is_found_past_the_old_limit(
    office: Office, committing_sessions: sessionmaker[Session]
) -> None:
    _register(office, "koval", number="найстаріший", due=-40, summary="Старий забутий лист")
    with committing_sessions.begin() as session:
        session.execute(
            text(
                "INSERT INTO documents (kind, number, doc_date, super_deadline, executor_id, "
                "review, summary, copy_number, note) SELECT 'incoming', n::text, :day, :due, :who, "
                "'open', 'Лист ' || n, '', '' FROM generate_series(1, 600) n"
            ),
            {"day": TODAY, "due": TODAY + timedelta(days=9), "who": office.ids["koval"]},
        )
    counts = _counts(office, "bondar")
    assert (counts["all"], counts["late"], counts["work"]) == (601, 1, 600)
    assert office.numbers("bondar", q="забутий") == ["найстаріший"]
    assert office.numbers("bondar", tab="late") == ["найстаріший"]
    last = office.numbers("bondar", sort="number", per=100, page=6)
    assert last == ["найстаріший"]
    seen = [n for p in range(7) for n in office.numbers("bondar", per=100, page=p)]
    assert len(seen) == len(set(seen)) == 601


def test_8_the_tabs_say_what_the_lists_hold(office: Office) -> None:
    _register(office, "melnyk", number="1")
    _register(office, "koval", number="2", due=-3)
    _register(office, "tkach", number="3", urgent=True)
    done = _register(office, "koval", number="4", summary="Готове")
    office.ok("koval", "post", f"/api/documents/{done}/complete")
    office.ok("bondar", "post", f"/api/documents/{done}/approve")
    office.prepared("koval")
    counts = _counts(office, "bondar")
    for tab, n in counts.items():
        assert len(office.numbers("bondar", tab=tab)) == n, tab
    assert counts == {
        "all": 5,
        "open": 3,
        "today": 4,
        "unassigned": 1,
        "late": 1,
        "work": 1,
        "review": 0,
        "closed": 1,
        "prepared": 1,
    }
    assert office.numbers("bondar", kind="incoming") == ["3", "1", "2", "4"]  # urgent first
    assert office.numbers("bondar", tab="open", sort="due")[0] == "3"
    assert office.numbers("bondar", who=office.ids["tkach"]) == ["3"]
    assert set(office.numbers("bondar", q="ткач")) == {"3"}
    assert office.ask("bondar", "get", "/api/documents", tab="nope").status_code == 422
    file = office.ask("bondar", "get", "/api/documents.xlsx", tab="late")
    assert [r[1].value for r in load_workbook(BytesIO(file.content))["Реєстр"].rows] == ["№", "2"]


def test_7_people_only_for_chiefs(office: Office) -> None:
    _chief_of(office, "koval", "melnyk")
    _register(office, "koval", due=-3)
    rows = {x["person"]["name"]: x for x in office.ok("bondar", "get", "/api/workload")}
    assert (rows["Коваль А."]["work"], rows["Коваль А."]["late"]) == (1, 1)
    assert rows["Ткач А."]["work"] == 0  # who is free is seen too
    assert [x["person"]["name"] for x in office.ok("melnyk", "get", "/api/workload")] == [
        "Коваль А.",
        "Мельник А.",
    ]
    assert office.ask("koval", "get", "/api/workload").status_code == 403
    assert {p["load"] for p in office.ok("koval", "get", "/api/people")} == {0}


def test_12_a_case_without_a_document_and_whose_text_is_seen(office: Office) -> None:
    case = office.ok("koval", "post", "/api/cases", number="07-15", title="Листування")
    assert (case["count"], case["responsible"]["name"]) == (0, "Коваль А.")
    assert office.ask("tkach", "post", "/api/cases", number="07-15").status_code == 400
    assert office.ask("bondar", "post", "/api/cases", number="02-12").status_code == 400
    started = office.ok(
        "bondar", "post", "/api/cases", number="02-12", responsible_id=office.ids["tkach"]
    )
    assert started["responsible"]["name"] == "Ткач А."
    doc = _register(office, "tkach", summary="Не для Коваля")
    office.ok("tkach", "put", f"/api/documents/{doc}/case", case_id=case["id"])
    entry = office.ok("koval", "get", f"/api/cases/{case['id']}")["entries"][0]
    assert (entry["number"], entry["summary"]) == ("214", None)
    entry = office.ok("bondar", "get", f"/api/cases/{case['id']}")["entries"][0]
    assert entry["summary"] == "Не для Коваля"
    # Коваль answers for the справа and numbers the sheets; his начальник does not see it
    _chief_of(office, "koval", "melnyk")
    assert office.ok("melnyk", "get", f"/api/cases/{case['id']}")["entries"] == []
    assert [(c["count"], c["waiting"]) for c in office.ok("melnyk", "get", "/api/cases")] == [
        (0, 0)
    ]
    assert [(c["count"], c["waiting"]) for c in office.ok("koval", "get", "/api/cases")] == [(1, 1)]


def test_14_who_hears_what(office: Office) -> None:
    doc = _register(office, "melnyk", summary="Лист")
    url = f"/api/documents/{doc}"
    assert _titles(office, "melnyk") == ["Новий документ на розпис"]
    assert _titles(office, "bondar") == []  # his own action
    office.ok("melnyk", "post", f"{url}/assign", executor_id=office.ids["koval"])
    assert _titles(office, "koval") == ["Вам призначено документ"]
    office.ok("koval", "post", f"{url}/complete")
    assert _titles(office, "melnyk")[0] == "Коваль А. виконав документ"
    office.ok("melnyk", "post", f"{url}/return", text="додайте перелік")
    assert _titles(office, "koval")[0] == "Повернули: додайте перелік"


def test_9_a_deadline_is_not_past_and_the_departments_is_within(
    office: Office, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(Documents, "today", lambda _: TODAY)

    def register(due: int, dated: int = -5) -> Response:
        return office.ask(
            "bondar",
            "post",
            "/api/documents",
            number=f"{due}/{dated}",
            doc_date=(TODAY + timedelta(days=dated)).isoformat(),
            super_deadline=(TODAY + timedelta(days=due)).isoformat(),
            addressee_ids=[office.ids["melnyk"]],
        )

    def assign(doc: int, due: int) -> int:
        day = (TODAY + timedelta(days=due)).isoformat()
        url = f"/api/documents/{doc}/assign"
        body = {"executor_id": office.ids["koval"], "dept_deadline": day}
        return office.ask("melnyk", "post", url, **body).status_code

    assert "раніше за сьогодні" in register(-1).json()["detail"]
    assert register(1, dated=2).status_code == 400  # before the document itself
    assert register(0, dated=0).status_code == 201  # the same day is allowed
    doc = register(5).json()["id"]
    assert [assign(doc, d) for d in (-1, 6, 5)] == [400, 400, 200]
    assert assign(register(5, dated=3).json()["id"], 2) == 400  # before the document's date
    late = _overdue(office)
    assert [assign(late, d) for d in (-4, -2, -3)] == [400, 400, 200]  # only the суперначальник's


def _overdue(office: Office) -> int:
    with pytest.MonkeyPatch.context() as before:
        before.setattr(Documents, "today", lambda _: TODAY - timedelta(days=9))
        return _register(office, "melnyk", number="old", due=-3)


def test_14_reminders_once_per_deadline(office: Office) -> None:
    _register(office, "koval", number="1", due=-3)
    _register(office, "koval", number="2", due=1)
    for _ in range(2):
        titles = _titles(office, "koval")
        assert titles.count("Строк завтра") == 1
        assert sum(t.startswith("Прострочено") for t in titles) == 1


def test_15_read_one_then_all_and_nobody_elses(office: Office) -> None:
    for number in ("1", "2", "3"):
        _register(office, "koval", number=number)
    bell = office.ok("koval", "get", "/api/notifications")
    assert bell["unread"] == 3
    first = bell["lines"][0]["id"]
    office.ok("tkach", "post", "/api/notifications/read", id=first)
    assert office.ok("koval", "get", "/api/notifications")["unread"] == 3
    office.ok("koval", "post", "/api/notifications/read", id=first)
    after = office.ok("koval", "get", "/api/notifications")
    assert (after["unread"], after["lines"][-1]["id"]) == (2, first)  # the read one goes down
    office.ok("koval", "post", "/api/notifications/read")
    assert office.ok("koval", "get", "/api/notifications")["unread"] == 0


def test_15_an_undone_action_takes_its_line_back(office: Office) -> None:
    doc = _register(office, "melnyk")
    url = f"/api/documents/{doc}"
    office.ok("melnyk", "post", f"{url}/assign", executor_id=office.ids["koval"])
    after = office.ok("melnyk", "post", f"{url}/undo", action="document_assigned")
    assert after["executor"] is None
    assert _titles(office, "koval") == []
    assert _titles(office, "melnyk") == ["Новий документ на розпис"]


def test_2_the_bell_of_the_former_executor_forgets_the_document(office: Office) -> None:
    doc = _register(office, "melnyk", summary="Не для чужих")
    url = f"/api/documents/{doc}"
    office.ok("melnyk", "post", f"{url}/assign", executor_id=office.ids["koval"])
    read = office.ok("koval", "get", "/api/notifications")["lines"][0]["id"]
    office.ok("koval", "post", "/api/notifications/read", id=read)
    office.ok("koval", "post", f"{url}/complete")
    office.ok("melnyk", "post", f"{url}/return", text="секрет")  # one read line, one unread
    office.ok("melnyk", "post", f"{url}/reassign", executor_id=office.ids["tkach"])
    assert office.ok("koval", "get", "/api/notifications") == {"unread": 0, "lines": []}
    assert office.ok("tkach", "get", "/api/notifications")["unread"] == 1
    # given back: his lines are his again, and one more
    office.ok("melnyk", "post", f"{url}/reassign", executor_id=office.ids["koval"])
    assert office.ok("koval", "get", "/api/notifications")["unread"] == 2


def _bell(office: Office, who: str) -> dict[str, tuple[str, bool]]:
    """№ → (level, read)."""
    lines = office.ok(who, "get", "/api/notifications")["lines"]
    return {x["number"]: (x["level"], x["read"]) for x in lines}


def test_live_3_all_read_but_the_urgent_until_opened(office: Office) -> None:
    urgent = _register(office, "koval", number="1", urgent=True)
    _register(office, "koval", number="2")
    read = "/api/notifications/read"
    office.ok("koval", "post", read)
    assert _bell(office, "koval") == {"1": ("urgent", False), "2": ("", True)}
    office.ok("tkach", "post", read, document_id=urgent)  # nobody else's
    assert _bell(office, "koval")["1"] == ("urgent", False)
    office.ok("koval", "post", read, document_id=urgent)
    assert _bell(office, "koval")["1"] == ("urgent", True)
    line = office.ok("koval", "get", "/api/notifications")["lines"][0]["id"]
    office.ok("koval", "post", read, id=line, read=False)
    assert office.ok("koval", "get", "/api/notifications")["unread"] == 1
    assert office.ask("koval", "post", read, read=False).status_code == 400


def test_live_1_overdue_is_red_and_4_made_urgent_is_told(office: Office) -> None:
    _register(office, "koval", number="1", due=-3)
    office.ok("koval", "post", "/api/notifications/read")
    lines = office.ok("koval", "get", "/api/notifications")["lines"]
    assert {x["level"] for x in lines if x["title"].startswith("Прострочено")} == {"late"}
    doc = _register(office, "melnyk", number="2")
    office.ok("bondar", "put", f"/api/documents/{doc}/urgent", urgent=True)
    assert _titles(office, "melnyk")[0] == "Виконати в першу чергу"
    office.ok("bondar", "put", f"/api/documents/{doc}/urgent", urgent=False)
    assert _bell(office, "melnyk")["2"][0] == ""


def test_live_4_reading_tells_his_other_screens(
    office: Office, monkeypatch: pytest.MonkeyPatch
) -> None:
    _register(office, "koval")
    told: list[int] = []
    monkeypatch.setattr(Bell, "look_again", lambda _, user_id: told.append(user_id))
    for _ in range(2):  # the second time nothing changes: no event, or the screens would circle
        office.ok("koval", "post", "/api/notifications/read")
    assert told == [office.ids["koval"]]
