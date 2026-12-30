"""The table of transitions in docs/contracts/two-chiefs.md, row by row, without a database."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, date, datetime

import pytest

from dilovod.domain import documents as d
from dilovod.domain.audit import Actor, Role
from dilovod.domain.documents import Document, Fields, Person, State
from dilovod.domain.errors import ConflictError, ForbiddenError, InputError

BONDAR = Person(1, "Бондар", Role.SUPERCHIEF)
HONCHAR = Person(2, "Гончар", Role.ADMIN)
MELNYK = Person(3, "Мельник", Role.CHIEF)
SHEVCHENKO = Person(4, "Шевченко", Role.CHIEF)
KOVAL = Person(5, "Коваль", Role.USER)
TKACH = Person(6, "Ткач", Role.USER)
OUTSIDER = Person(7, "Лисенко", Role.CHIEF)  # a начальник who is not in the розпис
EVERYONE = (BONDAR, HONCHAR, MELNYK, SHEVCHENKO, KOVAL, TKACH, OUTSIDER)

NOW = datetime(2027, 1, 15, 9, 0, tzinfo=UTC)
NEW = Document(
    id=1,
    number="214",
    doc_date=date(2026, 12, 28),
    super_deadline=date(2027, 1, 27),
    addressees=(MELNYK, SHEVCHENKO),
    chiefs=(MELNYK, SHEVCHENKO),
)


def by(person: Person) -> Actor:
    return Actor(person.name, person.id, is_admin=person.role is Role.ADMIN, role=person.role)


def working(document: Document = NEW) -> Document:
    """Мельник named Коваль, who wrote the стислий зміст."""
    return replace(
        d.assign(document, by(MELNYK), KOVAL), fields=Fields(summary="Лист щодо звітності")
    )


def on_review() -> Document:
    return d.complete(working(), by(KOVAL), NOW)


def closed() -> Document:
    return d.approve(on_review(), by(MELNYK))


def who_may(action: object, *args: object, document: Document) -> set[str]:
    allowed = set()
    for person in EVERYONE:
        try:
            action(document, by(person), *args)  # type: ignore[operator]
        except (ForbiddenError, InputError):
            continue
        allowed.add(person.name)
    return allowed


def test_who_may_do_what_in_every_state() -> None:
    lead = {"Мельник", "Бондар", "Гончар"}
    assert who_may(d.assign, TKACH, document=NEW) == lead | {"Шевченко"}
    assert who_may(d.complete, NOW, document=working()) == {"Коваль"}
    assert who_may(d.reassign, TKACH, document=working()) == lead
    assert who_may(d.reassign, TKACH, document=on_review()) == lead
    assert who_may(d.approve, document=on_review()) == lead
    assert who_may(d.send_back, "Неточний зміст", document=on_review()) == lead
    assert who_may(d.reopen, "не той рядок", document=closed()) == lead


def test_no_other_transitions() -> None:
    boss = by(BONDAR)
    for document in (NEW, working(), closed()):
        with pytest.raises(ConflictError):
            d.approve(document, boss)
        with pytest.raises(ConflictError):
            d.send_back(document, boss, "текст")
        if document.state is not State.CLOSED:
            with pytest.raises(ConflictError):
                d.reopen(document, boss, "текст")
    for document in (NEW, on_review(), closed()):
        with pytest.raises(ConflictError):
            d.complete(document, by(KOVAL), NOW)
        with pytest.raises(ConflictError):
            d.fill(document, by(KOVAL), Fields(summary="інше"))
    for document in (NEW, closed()):
        with pytest.raises(ConflictError):
            d.reassign(document, boss, TKACH)


def test_the_first_chief_leads_and_the_second_is_told_who_did_it() -> None:
    document = d.assign(NEW, by(MELNYK), KOVAL)
    assert (document.state, document.chief, document.executor) == (State.WORK, MELNYK, KOVAL)
    with pytest.raises(ConflictError, match="Мельник") as refused:
        d.assign(document, by(SHEVCHENKO), TKACH)
    assert refused.value.changed_by == "Мельник"


def test_a_chief_who_does_it_himself_is_not_reviewed() -> None:
    document = d.assign(NEW, by(SHEVCHENKO), SHEVCHENKO)
    with pytest.raises(InputError, match="стислий зміст"):
        d.complete(d.fill(document, by(SHEVCHENKO), Fields(summary="  ")), by(SHEVCHENKO), NOW)
    document = d.fill(document, by(SHEVCHENKO), Fields(summary="Лист"))
    assert d.complete(document, by(SHEVCHENKO), NOW).state is State.CLOSED


def test_the_superchief_replaces_the_executor_and_the_chief_still_reviews() -> None:
    document = d.reassign(on_review(), by(BONDAR), TKACH)
    assert (document.state, document.executor, document.chief) == (State.WORK, TKACH, MELNYK)
    assert document.fields.summary == "Лист щодо звітності" and document.done_at is None
    assert not d.sees(document, by(KOVAL))


def test_without_a_leading_chief_any_addressed_chief_reviews() -> None:
    document = replace(d.assign(NEW, by(BONDAR), TKACH), fields=Fields(summary="Лист"))
    assert document.chief is None
    document = d.complete(document, by(TKACH), NOW)
    assert who_may(d.approve, document=document) == {"Мельник", "Шевченко", "Бондар", "Гончар"}


def test_only_the_superchief_hands_over_and_only_inside_the_rozpys() -> None:
    with pytest.raises(ForbiddenError):
        d.reassign(working(), by(MELNYK), SHEVCHENKO)
    with pytest.raises(InputError, match="розпису"):
        d.reassign(working(), by(BONDAR), OUTSIDER)
    document = d.reassign(working(), by(BONDAR), SHEVCHENKO)
    assert (document.chief, document.executor) == (SHEVCHENKO, SHEVCHENKO)
    document = d.reassign(document, by(SHEVCHENKO), TKACH)
    assert document.chief == SHEVCHENKO
    with pytest.raises(ForbiddenError):
        d.reassign(document, by(MELNYK), KOVAL)


def test_addressed_straight_to_an_employee() -> None:
    document = replace(NEW, chiefs=(), executor=TKACH, fields=Fields(summary="Лист"))
    assert document.state is State.WORK
    document = d.complete(document, by(TKACH), NOW)
    assert who_may(d.approve, document=document) == {"Бондар", "Гончар"}


def test_return_and_reopen_need_words_and_keep_the_executor() -> None:
    with pytest.raises(InputError):
        d.send_back(on_review(), by(MELNYK), "  ")
    with pytest.raises(InputError):
        d.reopen(closed(), by(MELNYK), "")
    back = d.send_back(on_review(), by(MELNYK), " Неточний зміст ")
    again = d.reopen(closed(), by(MELNYK), "не той рядок")
    assert (back.note, again.note) == ("Неточний зміст", "не той рядок")
    for document in (back, again):
        assert (document.state, document.executor) == (State.WORK, KOVAL)
        assert document.done_at is None


def test_who_sees_it() -> None:
    def seen(document: Document) -> set[str]:
        return {p.name for p in EVERYONE if d.sees(document, by(p))}

    always = {"Бондар", "Гончар", "Мельник", "Шевченко"}
    assert seen(NEW) == always
    assert seen(closed()) == always | {"Коваль"}
    direct = replace(NEW, chiefs=(), executor=KOVAL)  # Ткач was replaced
    assert seen(direct) == {"Бондар", "Гончар", "Коваль"}


def test_who_can_be_the_executor() -> None:
    for person in (BONDAR, HONCHAR, replace(KOVAL, blocked=True)):
        with pytest.raises(InputError):
            d.assign(NEW, by(MELNYK), person)
    with pytest.raises(InputError, match="вже виконавець"):
        d.reassign(working(), by(MELNYK), KOVAL)


def test_the_department_deadline_is_not_later_than_the_superchiefs() -> None:
    assert d.assign(NEW, by(MELNYK), KOVAL).dept_deadline is None  # optional
    document = d.assign(NEW, by(MELNYK), KOVAL, date(2027, 1, 27))
    assert document.dept_deadline == date(2027, 1, 27)
    assert d.reassign(document, by(BONDAR), TKACH).dept_deadline == date(2027, 1, 27)
    with pytest.raises(InputError, match="пізніше"):
        d.assign(NEW, by(MELNYK), KOVAL, date(2027, 1, 28))
    with pytest.raises(InputError, match="співробітника"):
        d.assign(NEW, by(MELNYK), MELNYK, date(2027, 1, 20))
    own = d.assign(NEW, by(MELNYK), MELNYK)
    assert d.reassign(own, by(MELNYK), KOVAL, date(2027, 1, 20)).dept_deadline


def test_nobody_reviews_his_own_work_after_a_change_of_role() -> None:
    direct = replace(NEW, chiefs=(), executor=TKACH, fields=Fields(summary="Лист"))
    for role in (Role.CHIEF, Role.SUPERCHIEF, Role.ADMIN):
        promoted = replace(TKACH, role=role)
        document = d.complete(replace(direct, executor=promoted), by(promoted), NOW)
        assert document.state is State.REVIEW
        with pytest.raises(ForbiddenError):
            d.approve(document, by(promoted))
        with pytest.raises(ForbiddenError):
            d.send_back(document, by(promoted), "передумав")


def test_a_leading_chief_who_is_no_longer_a_chief() -> None:
    demoted = replace(MELNYK, role=Role.USER)
    document = replace(working(), chief=demoted, chiefs=(SHEVCHENKO,))
    assert not d.sees(document, by(demoted))
    assert d.reassign(document, by(SHEVCHENKO), TKACH).chief == SHEVCHENKO
    assert d.reassign(document, by(BONDAR), TKACH).chief is None
    again = d.reassign(document, by(BONDAR), demoted)
    assert d.complete(again, by(demoted), NOW).state is State.REVIEW


def test_only_the_executor_fills_the_fields() -> None:
    assert who_may(_fill, document=working()) == {"Коваль"}
    document = d.fill(working(), by(KOVAL), Fields(None, "Лист", " 1 ", 3))
    assert document.fields == Fields(None, "Лист", "1", 3)
    broken = d.fill(working(), by(KOVAL), Fields(summary="Ли\0ст\ud800"))
    assert broken.fields.summary == "Лист"
    assert d.fill(document, by(KOVAL), Fields()).fields == Fields()  # emptied
    for sheets in (0, 10**12):
        with pytest.raises(InputError):
            d.fill(working(), by(KOVAL), Fields(sheets=sheets))


def _fill(document: Document, actor: Actor) -> Document:
    return d.fill(document, actor, Fields(summary="Інше"))
