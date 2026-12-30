"""docs/contracts/stages4-7.md through the API, as real people: «Терміново», «Календар»,
«Статистика», «Звірка»."""

from __future__ import annotations

from io import BytesIO

import openpyxl
from office import PASSWORD, Office


def assign(o: Office, doc: int, who: str = "koval", deadline: str | None = None) -> None:
    o.ok(
        "melnyk",
        "post",
        f"/api/documents/{doc}/assign",
        executor_id=o.ids[who],
        dept_deadline=deadline,
    )


# --- «Терміново», rules 1–3 ---


def test_urgent_only_the_superchief_marks_it_and_it_comes_first(office: Office) -> None:
    first = office.register("melnyk", number="214").json()
    second = office.register("melnyk", number="215").json()
    assert (
        office.ask("melnyk", "put", f"/api/documents/{first['id']}/urgent", urgent=True).status_code
        == 403
    )
    marked = office.ok("bondar", "put", f"/api/documents/{first['id']}/urgent", urgent=True)
    assert marked["urgent"] is True
    assert office.numbers("melnyk") == ["214", "215"]  # the urgent one first, though older
    assert ("bondar", "document_urgent", "№ 214: терміново") in office.journal()
    assert second["urgent"] is False


def test_urgent_at_registration(office: Office) -> None:
    doc = office.ok(
        "bondar",
        "post",
        "/api/documents",
        number="216",
        doc_date="2026-12-28",
        super_deadline="2027-01-27",
        addressee_ids=[office.ids["melnyk"]],
        urgent=True,
    )
    assert doc["urgent"] is True
    assert office.journal()[-1][2].endswith(", терміново")


# --- «Календар», rules 4–6 ---


def test_calendar_the_deadline_that_counts_and_only_what_he_sees(office: Office) -> None:
    doc = office.register("melnyk", number="214").json()  # due 27.01.2027
    other = office.register("shevchenko", number="215").json()
    assign(office, doc["id"], deadline="2027-01-20")
    january = {"start": "2027-01-01", "end": "2027-01-31"}
    seen = office.ok("melnyk", "get", "/api/calendar", **january)
    assert [(d["number"], d["dept_deadline"]) for d in seen] == [("214", "2027-01-20")]
    assert [d["number"] for d in office.ok("koval", "get", "/api/calendar", **january)] == ["214"]
    everything = office.ok("bondar", "get", "/api/calendar", **january)
    assert {d["id"] for d in everything} == {doc["id"], other["id"]}
    bad = office.ask("bondar", "get", "/api/calendar", start="2027-02-01", end="2027-01-01")
    assert bad.status_code == 400


# --- «Статистика», rules 9–12 ---


def test_stats_counts_people_and_is_for_chiefs_only(office: Office) -> None:
    on_time = office.register("melnyk", number="214").json()
    open_ = office.register("melnyk", number="215").json()
    assign(office, on_time["id"])
    assign(office, open_["id"], "tkach")
    form = {"classification_id": None, "summary": "Лист", "copy_number": "", "sheets": None}
    office.ok("koval", "put", f"/api/documents/{on_time['id']}/fields", **form)
    office.ok("koval", "post", f"/api/documents/{on_time['id']}/complete")
    period = {"start": "2026-12-01", "end": "2026-12-31"}
    stats = office.ok("bondar", "get", "/api/stats", **period)
    assert (stats["incoming"], stats["prepared"], stats["closed"]) == (2, 0, 0)
    rows = {
        p["person"]["name"]: (p["received"], p["on_time"], p["late"], p["overdue"])
        for p in stats["people"]
    }
    assert rows == {"Коваль А.": (1, 1, 0, 0), "Ткач А.": (1, 0, 0, 0)}
    assert office.ask("koval", "get", "/api/stats", **period).status_code == 403


def test_stats_file_has_the_three_sheets(office: Office) -> None:
    office.register("melnyk")
    response = office.ask("bondar", "get", "/api/stats.xlsx", start="2026-12-01", end="2026-12-31")
    assert response.status_code == 200
    wb = openpyxl.load_workbook(BytesIO(response.content))
    assert wb.sheetnames == ["По людях", "По результатах", "Документи"]
    assert wb["Документи"]["B2"].value == "214"


# --- «Звірка», rules 13–16 ---


def test_reconcile_only_with_the_right_and_only_his_department(office: Office) -> None:
    office.register("melnyk", number="214")
    office.register("shevchenko", number="215")
    assert office.ask("tkach", "get", "/api/reconcile").status_code == 403
    office.ok(
        "honchar",
        "put",
        f"/api/users/{office.ids['tkach']}/reconcile",
        chief_id=office.ids["melnyk"],
    )
    assert office.ok("tkach", "get", "/api/me")["reconcile"] is True
    login = office.clients["tkach"].post(
        "/api/login", json={"login": "tkach", "password": PASSWORD}
    )
    assert login.json()["reconcile"] is True  # the app takes the user from the sign-in
    rows = office.ok("tkach", "get", "/api/reconcile")
    assert [r["document"]["number"] for r in rows] == ["214"]
    assert rows[0]["mark"] is None
    other = next(
        d for d in office.ok("bondar", "get", "/api/documents")["rows"] if d["number"] == "215"
    )
    assert (
        office.ask("tkach", "put", f"/api/reconcile/{other['id']}", found=False).status_code == 404
    )


def test_reconcile_mark_replaces_the_last_journal_keeps_all(office: Office) -> None:
    doc = office.register("melnyk").json()
    office.ok("honchar", "put", f"/api/users/{office.ids['tkach']}/reconcile", everything=True)
    office.ok("tkach", "put", f"/api/reconcile/{doc['id']}", found=False, comment="шукаємо")
    mark = office.ok("tkach", "put", f"/api/reconcile/{doc['id']}", found=True)
    assert (mark["found"], mark["comment"], mark["by"]) == (True, "", "Ткач А.")
    assert office.ok("tkach", "get", "/api/reconcile")[0]["mark"]["found"] is True
    said = [d for _, a, d in office.journal() if a == "reconcile_marked"]
    assert said == ["№ 214: не знайдено (шукаємо)", "№ 214: є"]
    sheet = openpyxl.load_workbook(
        BytesIO(office.ask("tkach", "get", "/api/reconcile.xlsx").content)
    ).active
    assert sheet is not None and sheet["H2"].value == "не долучено до справи"


def test_reconcile_right_is_all_or_one_department(office: Office) -> None:
    both = office.ask(
        "honchar",
        "put",
        f"/api/users/{office.ids['tkach']}/reconcile",
        everything=True,
        chief_id=office.ids["melnyk"],
    )
    assert both.status_code == 400
    not_chief = office.ask(
        "honchar",
        "put",
        f"/api/users/{office.ids['tkach']}/reconcile",
        chief_id=office.ids["koval"],
    )
    assert not_chief.status_code == 400
