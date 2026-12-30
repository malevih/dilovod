"""docs/contracts/redesign.md: помічники, «ред.», pages, the numbers of the tabs, the bell."""

from __future__ import annotations

from datetime import datetime, timedelta
from io import BytesIO
from typing import Any
from zoneinfo import ZoneInfo

from office import Office
from openpyxl import load_workbook
from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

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


def _titles(office: Office, who: str) -> list[str]:
    return [x["title"] for x in office.ok(who, "get", "/api/notifications")["lines"]]


def _counts(office: Office, who: str, **params: Any) -> dict[str, int]:
    counts: dict[str, int] = office.ok(who, "get", "/api/documents", **params)["counts"]
    return counts


def test_1_a_helper_sees_and_fills_but_does_not_finish(office: Office) -> None:
    doc = _register(office, "melnyk")
    url = f"/api/documents/{doc}"
    assert not office.sees("tkach", doc)
    after = office.ok(
        "melnyk",
        "post",
        f"{url}/assign",
        executor_id=office.ids["koval"],
        helper_ids=[office.ids["tkach"]],
    )
    assert after["executor"]["name"] == "Коваль А."
    assert [p["name"] for p in after["helpers"]] == ["Ткач А."]
    assert office.sees("tkach", doc)
    assert office.numbers("tkach") == ["214"]
    assert [d["id"] for d in office.ok("tkach", "get", "/api/desk")] == [doc]
    office.ok("tkach", "put", f"{url}/fields", summary="Лист")
    assert office.ask("tkach", "post", f"{url}/complete").status_code == 403
    assert office.ask("tkach", "put", f"{url}/case", number="01-02").status_code == 403
    assert office.ok("koval", "post", f"{url}/complete")["state"] == "review"


def test_2_several_employees_the_first_is_the_main_one(office: Office) -> None:
    doc = _register(office, "tkach", "koval")
    card = office.ok("koval", "get", f"/api/documents/{doc}")
    assert card["executor"]["name"] == "Ткач А."
    assert [p["name"] for p in card["helpers"]] == ["Коваль А."]
    assert office.register("melnyk", "koval").status_code == 400


def test_3_who_changes_the_helpers(office: Office) -> None:
    doc = _register(office, "melnyk")
    url = f"/api/documents/{doc}"
    office.ok("melnyk", "post", f"{url}/assign", executor_id=office.ids["koval"])
    tkach, koval = office.ids["tkach"], office.ids["koval"]
    assert office.ask("koval", "put", f"{url}/helpers", helper_ids=[tkach]).status_code == 403
    assert office.ask("melnyk", "put", f"{url}/helpers", helper_ids=[koval]).status_code == 400
    assert office.ok("melnyk", "put", f"{url}/helpers", helper_ids=[tkach])["helpers"]
    # the помічник becomes the виконавець: he is not his own помічник
    after = office.ok("melnyk", "post", f"{url}/reassign", executor_id=tkach)
    assert (after["executor"]["id"], after["helpers"]) == (tkach, [])
    assert not office.sees("koval", doc)


def test_4_two_people_fill_different_fields_and_both_stay(office: Office) -> None:
    doc = _register(office, "koval", "tkach")
    url = f"/api/documents/{doc}/fields"
    office.ok("koval", "put", url, summary="Лист")
    after = office.ok("tkach", "put", url, sheets=4)  # his screen still has no зміст
    assert (after["summary"], after["sheets"]) == ("Лист", 4)
    assert office.ok("koval", "put", url, sheets=None)["sheets"] is None  # emptied, not skipped


def test_5_red_is_shown_only_when_somebody_else_changed_the_text(office: Office) -> None:
    doc = _register(office, "koval", "tkach", summary="Запит")
    url = f"/api/documents/{doc}/fields"
    assert office.ok("koval", "get", f"/api/documents/{doc}")["summary_editor"] is None
    after = office.ok("koval", "put", url, summary="Запит міністерства")
    assert after["summary_editor"]["name"] == "Коваль А."
    assert office.ok("tkach", "put", url, summary="Запит 2")["summary_editor"]["name"] == "Ткач А."
    assert office.ok("tkach", "put", url, sheets=2)["summary_editor"]["name"] == "Ткач А."
    history = office.ok("koval", "get", f"/api/documents/{doc}/history")
    assert [h["name"] for h in history] == ["Ткач А.", "Ткач А.", "Коваль А.", "Бондар А."]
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
    _register(office, "koval", "tkach", number="3", urgent=True)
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
    office.ok(
        "honchar",
        "put",
        f"/api/users/{office.ids['koval']}/chief",
        chief_id=office.ids["melnyk"],
    )
    _register(office, "koval", due=-3)
    rows = {x["person"]["name"]: x for x in office.ok("bondar", "get", "/api/workload")}
    assert (rows["Коваль А."]["work"], rows["Коваль А."]["late"]) == (1, 1)
    assert rows["Ткач А."]["work"] == 0  # who is free is seen too
    # not his document (registered straight on the employee), but his person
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


def test_14_who_hears_what(office: Office) -> None:
    doc = _register(office, "melnyk", summary="Лист")
    url = f"/api/documents/{doc}"
    assert _titles(office, "melnyk") == ["Новий документ на розпис"]
    assert _titles(office, "bondar") == []  # his own action
    office.ok(
        "melnyk",
        "post",
        f"{url}/assign",
        executor_id=office.ids["koval"],
        helper_ids=[office.ids["tkach"]],
    )
    assert _titles(office, "koval") == ["Вам призначено документ"]
    assert _titles(office, "tkach") == ["Ви помічник у документі"]
    office.ok("koval", "post", f"{url}/complete")
    assert _titles(office, "melnyk")[0] == "Коваль А. виконав документ"
    office.ok("melnyk", "post", f"{url}/return", text="додайте перелік")
    assert _titles(office, "koval")[0] == "Повернули: додайте перелік"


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
    office.ok(
        "melnyk",
        "post",
        f"{url}/assign",
        executor_id=office.ids["koval"],
        helper_ids=[office.ids["tkach"]],
    )
    after = office.ok("melnyk", "post", f"{url}/undo", action="document_assigned")
    assert (after["executor"], after["helpers"]) == (None, [])
    assert _titles(office, "koval") == _titles(office, "tkach") == []
    assert _titles(office, "melnyk") == ["Новий документ на розпис"]
