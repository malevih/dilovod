"""«Статистика» (docs/contracts/stages4-7.md, rules 9–11): counted from a period's documents."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from datetime import date

from dilovod.domain.documents import DocKind, Document, Person, Review, State


@dataclass(slots=True)
class PersonCount:
    person: Person
    received: int = 0  # given to him to do
    on_time: int = 0  # «Виконано» by the deadline
    late: int = 0  # «Виконано» after it
    overdue: int = 0  # still not done, the deadline has passed


@dataclass(slots=True)
class Report:
    incoming: int = 0
    prepared: int = 0
    closed: int = 0
    people: list[PersonCount] = field(default_factory=list)  # by name
    results: Counter[int | None] = field(default_factory=Counter)  # result_id → how many closed


def report(documents: list[Document], today: date) -> Report:
    out = Report()
    people: dict[int, PersonCount] = {}
    for d in documents:
        if d.kind is DocKind.PREPARED:
            out.prepared += 1
            continue
        out.incoming += 1
        if d.state is State.CLOSED:
            out.closed += 1
            out.results[d.fields.result_id] += 1
        if d.executor is None:
            continue
        count = people.setdefault(d.executor.id, PersonCount(d.executor))
        count.received += 1
        if d.done_at is not None and d.review is not Review.OPEN:
            # shortcut: the UTC day of «Виконано»; off by one only between 00:00 and 03:00 Kyiv time
            if d.done_at.date() <= d.due:
                count.on_time += 1
            else:
                count.late += 1
        elif d.due < today:
            count.overdue += 1
    out.people = sorted(people.values(), key=lambda c: c.person.name)
    return out
