"""docs/contracts/stages4-7.md, rule 10: what «Статистика» counts, without a database."""

from __future__ import annotations

from datetime import UTC, date, datetime

from dilovod.domain.audit import Role
from dilovod.domain.documents import DocKind, Document, Fields, Person, Review
from dilovod.domain.stats import report

KOVAL = Person(1, "Коваль А.", Role.USER)
DUE = date(2027, 1, 20)


def doc(review: Review = Review.OPEN, done: date | None = None, **kw: object) -> Document:
    at = datetime(done.year, done.month, done.day, 12, tzinfo=UTC) if done else None
    base: dict[str, object] = dict(
        id=1,
        number="1",
        doc_date=date(2027, 1, 1),
        super_deadline=DUE,
        addressees=(),
        executor=KOVAL,
        review=review,
        done_at=at,
    )
    return Document(**{**base, **kw})  # type: ignore[arg-type]


def test_on_time_late_and_overdue_by_the_deadline_that_counts() -> None:
    found = report(
        [
            doc(Review.APPROVED, DUE, fields=Fields(result_id=7)),  # on the day: on time
            doc(Review.DONE, date(2027, 1, 21)),  # a day late, waits for review
            doc(),  # still open, past the deadline
            doc(dept_deadline=date(2027, 1, 30)),  # open, the відділ's deadline not yet
            doc(kind=DocKind.PREPARED),
            doc(executor=None),
        ],
        today=date(2027, 1, 25),
    )
    assert (found.incoming, found.prepared, found.closed) == (5, 1, 1)
    [koval] = found.people
    assert (koval.received, koval.on_time, koval.late, koval.overdue) == (4, 1, 1, 1)
    assert found.results == {7: 1}
