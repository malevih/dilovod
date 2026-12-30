"""docs/contracts/stage2-roles.md, rules 9–13: «Скасувати» through the API, as real people."""

from __future__ import annotations

from typing import Any

from office import Office
from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker


def undo(o: Office, who: str, doc: int, action: str) -> Any:
    return o.ask(who, "post", f"/api/documents/{doc}/undo", action=action)


def fill(o: Office, who: str, doc: int, summary: str) -> Any:
    form = {"classification_id": None, "summary": summary, "copy_number": "", "sheets": None}
    return o.ok(who, "put", f"/api/documents/{doc}/fields", **form)


def state(o: Office, who: str, doc: int) -> Any:
    return o.ok(who, "get", f"/api/documents/{doc}")


def test_registration_undone_the_document_goes_the_journal_keeps_both(office: Office) -> None:
    doc = office.register("melnyk").json()
    assert undo(office, "bondar", doc["id"], "document_registered").status_code == 204
    assert office.numbers("bondar") == []
    assert [a for _, a, _ in office.journal()] == ["document_registered", "document_undone"]


def test_assign_undone_back_without_executor_then_another(office: Office) -> None:
    doc = office.register("melnyk").json()
    office.ok(
        "melnyk", "post", f"/api/documents/{doc['id']}/assign", executor_id=office.ids["koval"]
    )
    back = undo(office, "melnyk", doc["id"], "document_assigned")
    assert back.status_code == 200, back.text
    after = back.json()
    assert (after["state_label"], after["executor"], after["chief"]) == (
        "Без виконавця",
        None,
        None,
    )
    assert not office.sees("koval", doc["id"])  # the executor's list lost it too
    tkach = office.ok(
        "melnyk", "post", f"/api/documents/{doc['id']}/assign", executor_id=office.ids["tkach"]
    )
    assert tkach["executor"]["name"] == "Ткач А."


def test_not_after_someone_else_changed_it(office: Office) -> None:
    doc = office.register("melnyk").json()
    office.ok(
        "melnyk", "post", f"/api/documents/{doc['id']}/assign", executor_id=office.ids["koval"]
    )
    fill(office, "koval", doc["id"], "Лист КМУ")
    refused = undo(office, "melnyk", doc["id"], "document_assigned")
    assert refused.status_code == 400 and "змінили після вас" in refused.json()["detail"]
    kept = state(office, "melnyk", doc["id"])
    assert (kept["executor"]["name"], kept["summary"]) == ("Коваль А.", "Лист КМУ")


def test_only_ones_own_and_only_the_action_named(office: Office) -> None:
    doc = office.register("melnyk", "shevchenko").json()
    office.ok(
        "melnyk", "post", f"/api/documents/{doc['id']}/assign", executor_id=office.ids["koval"]
    )
    assert undo(office, "shevchenko", doc["id"], "document_assigned").status_code == 400
    assert undo(office, "bondar", doc["id"], "document_assigned").status_code == 400
    assert undo(office, "melnyk", doc["id"], "document_registered").status_code == 400
    assert state(office, "melnyk", doc["id"])["executor"]["name"] == "Коваль А."


def test_not_after_a_minute(office: Office, committing_sessions: sessionmaker[Session]) -> None:
    doc = office.register("melnyk").json()
    office.ok(
        "melnyk", "post", f"/api/documents/{doc['id']}/assign", executor_id=office.ids["koval"]
    )
    with committing_sessions.begin() as session:  # the action was 61 s ago
        session.execute(text("UPDATE audit_log SET at = at - interval '61 seconds'"))
    assert undo(office, "melnyk", doc["id"], "document_assigned").status_code == 400


def test_completed_undone_back_in_work_with_its_deadline(office: Office) -> None:
    doc = office.register("koval").json()
    url = f"/api/documents/{doc['id']}"
    fill(office, "koval", doc["id"], "Лист")
    office.ok("koval", "post", f"{url}/complete")
    after = undo(office, "koval", doc["id"], "document_completed").json()
    assert (after["state_label"], after["done_at"], after["summary"]) == ("В роботі", None, "Лист")
    assert after["super_deadline"] == "2027-01-27"


def test_closed_and_returned_undone_back_on_review(office: Office) -> None:
    doc = office.register("melnyk").json()
    url = f"/api/documents/{doc['id']}"
    office.ok("melnyk", "post", f"{url}/assign", executor_id=office.ids["koval"])
    fill(office, "koval", doc["id"], "Лист")
    office.ok("koval", "post", f"{url}/complete")
    office.ok("melnyk", "post", f"{url}/approve")
    assert (
        undo(office, "melnyk", doc["id"], "document_approved").json()["state_label"]
        == "На перевірці"
    )
    office.ok("melnyk", "post", f"{url}/return", text="Додати аркуші")
    after = undo(office, "melnyk", doc["id"], "document_returned").json()
    assert (after["state_label"], after["note"]) == ("На перевірці", "")


def test_filing_undone_out_of_the_case_and_the_new_case_gone(office: Office) -> None:
    doc = office.register("koval").json()
    office.ok("koval", "put", f"/api/documents/{doc['id']}/case", number="07-15", title="Рапорти")
    after = undo(office, "koval", doc["id"], "document_filed").json()
    assert after["filing"] is None
    assert office.ok("koval", "get", "/api/cases/choices") == []


def test_volume_undone_back_to_empty(office: Office) -> None:
    doc = office.register("koval").json()
    office.ok("koval", "put", f"/api/documents/{doc['id']}/case", number="07-15", title="")
    office.ok("koval", "put", f"/api/documents/{doc['id']}/filing", volume=2, sheets="14–15")
    after = undo(office, "koval", doc["id"], "filing_changed").json()
    assert (after["filing"]["volume"], after["filing"]["sheets"]) == (None, "")


def test_an_undone_action_is_not_undone_twice_and_the_journal_only_grows(office: Office) -> None:
    doc = office.register("melnyk").json()
    office.ok(
        "melnyk", "post", f"/api/documents/{doc['id']}/assign", executor_id=office.ids["koval"]
    )
    before = office.journal()
    assert undo(office, "melnyk", doc["id"], "document_assigned").status_code == 200
    assert undo(office, "melnyk", doc["id"], "document_assigned").status_code == 400
    after = office.journal()
    assert after[: len(before)] == before
    assert after[-1][1:] == ("document_undone", "№ 214: скасував — призначив виконавця")
