"""docs/contracts/prepared-and-cases.md: the rules without a database."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, date, datetime

import pytest

from dilovod.domain import cases as c
from dilovod.domain import documents as d
from dilovod.domain.audit import Actor, Role
from dilovod.domain.cases import Case, Location
from dilovod.domain.documents import DocKind, Fields, Person, State
from dilovod.domain.errors import ConflictError, ForbiddenError, InputError

BONDAR = Person(1, "Бондар", Role.SUPERCHIEF)
MELNYK = Person(3, "Мельник", Role.CHIEF)
SHEVCHENKO = Person(4, "Шевченко", Role.CHIEF)
KOVAL = Person(5, "Коваль", Role.USER)
TKACH = Person(6, "Ткач", Role.USER)
NOW = datetime(2027, 1, 15, 9, 0, tzinfo=UTC)
DAY = date(2026, 12, 28)


def by(person: Person) -> Actor:
    return Actor(person.name, person.id, role=person.role)


def register(*people: Person, who: Person = BONDAR) -> d.Document:
    return d.register(by(who), "214", DAY, None, date(2027, 1, 27), people)


def test_registration_on_chiefs_waits_for_an_executor() -> None:
    doc = register(MELNYK, SHEVCHENKO)
    assert (doc.state, doc.chiefs, doc.executor) == (State.UNASSIGNED, (MELNYK, SHEVCHENKO), None)


def test_registration_on_one_employee_starts_the_work() -> None:
    doc = register(KOVAL)
    assert (doc.state, doc.executor, doc.chiefs) == (State.WORK, KOVAL, ())


def test_chiefs_with_an_employee_the_work_starts_and_one_of_them_reviews() -> None:
    """first-trial.md, rule 18: his own начальник, or the first one picked."""
    doc = register(MELNYK, KOVAL, SHEVCHENKO)
    assert (doc.state, doc.executor, doc.leader) == (State.WORK, KOVAL, MELNYK)
    assert doc.chiefs == (MELNYK, SHEVCHENKO)
    his = replace(KOVAL, chief_id=SHEVCHENKO.id)
    assert register(MELNYK, SHEVCHENKO, his).leader == SHEVCHENKO


@pytest.mark.parametrize(
    "people",
    [(), (KOVAL, TKACH), (MELNYK, KOVAL, TKACH), (MELNYK, MELNYK), (BONDAR,)],
)
def test_what_a_rozpys_cannot_be(people: tuple[Person, ...]) -> None:
    with pytest.raises(InputError):
        register(*people)


def test_only_the_superchief_registers() -> None:
    with pytest.raises(ForbiddenError):
        register(MELNYK, who=MELNYK)


def test_a_blocked_person_is_not_in_a_rozpys() -> None:
    with pytest.raises(InputError, match="заблоковано"):
        register(replace(MELNYK, blocked=True))


@pytest.mark.parametrize(
    ("typed", "number"), [("412", "13/412"), (" 13/412 ", "13/412"), ("412/1", "13/412/1")]
)
def test_the_prepared_number(typed: str, number: str) -> None:
    assert d.prepared_number(typed) == number


@pytest.mark.parametrize("typed", ["", "13/", "4 12"])
def test_a_prepared_number_that_is_not_one(typed: str) -> None:
    with pytest.raises(InputError):
        d.prepared_number(typed)


def prepared(author: Person = KOVAL, chief: Person = MELNYK) -> d.Document:
    return d.create_prepared(by(author), author, "412", DAY, chief, Fields(summary="Відповідь"))


def test_a_prepared_one_is_a_record_without_review() -> None:
    doc = prepared()
    assert (doc.kind, doc.state, doc.leader) == (DocKind.PREPARED, State.PREPARED, MELNYK)
    assert {p.name for p in (BONDAR, KOVAL, MELNYK) if d.sees(doc, by(p))} == {
        "Бондар",
        "Коваль",
        "Мельник",
    }
    assert not d.sees(doc, by(SHEVCHENKO)) and not d.sees(doc, by(TKACH))
    with pytest.raises(ConflictError):
        d.complete(doc, by(KOVAL), NOW)
    with pytest.raises(ConflictError):
        d.fill(doc, by(KOVAL), Fields(summary="x"))


def test_a_prepared_one_has_no_result() -> None:
    with pytest.raises(InputError, match="результат"):
        d.create_prepared(by(KOVAL), KOVAL, "412", DAY, MELNYK, Fields(result_id=1))


def test_a_chief_who_prepares_is_his_own_chief() -> None:
    assert prepared(SHEVCHENKO, MELNYK).chief == SHEVCHENKO


def test_the_chosen_chief_must_be_a_chief() -> None:
    with pytest.raises(InputError):
        prepared(KOVAL, TKACH)


def test_only_the_author_or_an_overseer_edits() -> None:
    doc = prepared()
    with pytest.raises(ForbiddenError):
        d.edit_prepared(doc, by(TKACH), DAY, MELNYK, Fields())
    assert d.edit_prepared(doc, by(BONDAR), DAY, SHEVCHENKO, Fields()).chief == SHEVCHENKO
    with pytest.raises(ConflictError):
        d.edit_prepared(register(KOVAL), by(KOVAL), DAY, MELNYK, Fields())


CASE = Case(10, "07-15", "Рапорти", KOVAL, responsible_chief_id=MELNYK.id)


def test_who_sees_a_case() -> None:
    assert [
        p.name for p in (BONDAR, MELNYK, SHEVCHENKO, KOVAL, TKACH) if c.sees_case(CASE, by(p))
    ] == [
        "Бондар",
        "Мельник",
        "Коваль",
    ]


def test_the_one_who_starts_a_case_answers_for_it() -> None:
    case = c.new_case(by(TKACH), TKACH, " 07-16 ", "Листи", None)
    assert (case.number, case.responsible) == ("07-16", TKACH)
    with pytest.raises(InputError):
        c.new_case(by(TKACH), TKACH, " ", "", None)


def test_filing_needs_the_executor_and_the_work_going_on() -> None:
    doc = register(KOVAL)
    filing = c.file(doc, by(KOVAL), CASE, None, NOW)
    assert (filing.case_id, filing.waiting) == (CASE.id, True)
    assert c.file(doc, by(KOVAL), CASE, filing, NOW) is filing  # the same справа again
    with pytest.raises(ForbiddenError):
        c.file(doc, by(BONDAR), CASE, None, NOW)
    closed = replace(doc, review=d.Review.APPROVED)
    with pytest.raises(InputError):
        c.file(closed, by(KOVAL), CASE, None, NOW)
    assert c.file(prepared(), by(KOVAL), CASE, None, NOW).case_id == CASE.id


def test_the_volume_is_the_responsible_ones() -> None:
    filing = c.file(register(KOVAL), by(KOVAL), CASE, None, NOW)
    filled = c.fill_filing(filing, CASE, by(KOVAL), 2, " 14–15 ", Location.IN_CASE)
    assert (filled.volume, filled.sheets, filled.waiting) == (2, "14–15", False)
    with pytest.raises(ForbiddenError):
        c.fill_filing(filing, CASE, by(MELNYK), 2, "1", Location.IN_CASE)
    with pytest.raises(InputError):
        c.fill_filing(filing, CASE, by(KOVAL), 0, "1", Location.IN_CASE)
    assert c.fill_filing(filing, CASE, by(BONDAR), 1, "1", Location.DESTROYED).location is (
        Location.DESTROYED
    )


def test_only_an_overseer_changes_the_responsible() -> None:
    with pytest.raises(ForbiddenError):
        c.change_responsible(CASE, by(MELNYK), TKACH)
    assert c.change_responsible(CASE, by(BONDAR), TKACH).responsible == TKACH
    with pytest.raises(InputError):
        c.change_responsible(CASE, by(BONDAR), BONDAR)
