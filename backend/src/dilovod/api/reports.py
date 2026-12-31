"""«Терміново», «Календар», «Статистика», «Звірка» and their Excel files
(docs/contracts/stages4-7.md). Who may see what is decided below the API, for every request."""

from __future__ import annotations

from datetime import date, datetime, timedelta

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field

from dilovod.api.deps import CurrentActor
from dilovod.api.documents import DocumentOut, Id, PersonOut
from dilovod.api.files import xlsx
from dilovod.application.cases import CaseBook
from dilovod.application.documents import DocumentFlow
from dilovod.application.excel import book
from dilovod.application.reconcile import Reconciliation, Row
from dilovod.domain.documents import Document, State
from dilovod.domain.errors import InputError
from dilovod.domain.stats import Report
from dilovod.infrastructure.db.reconcile import Mark

router = APIRouter(tags=["reports"])
MAX_DAYS = 400  # a year and a bit: a «Статистика» period or a calendar view


def _flow(request: Request) -> DocumentFlow:
    flow: DocumentFlow = request.app.state.documents
    return flow


def _reconciliation(request: Request) -> Reconciliation:
    r: Reconciliation = request.app.state.reconciliation
    return r


def _period(start: date, end: date) -> None:
    if end < start:
        raise InputError("Кінець періоду раніше за початок.")
    if end - start > timedelta(days=MAX_DAYS):
        raise InputError("Період: до року.")


class UrgentIn(BaseModel):
    urgent: bool


@router.put("/api/documents/{document_id}/urgent")
def urgent(document_id: Id, body: UrgentIn, actor: CurrentActor, request: Request) -> DocumentOut:
    document = _flow(request).mark_urgent(document_id, actor, body.urgent)
    book_: CaseBook = request.app.state.cases
    return DocumentOut.of(document, book_.filings_of([document_id]).get(document_id))


class DeadlineIn(BaseModel):
    deadline: date


@router.put("/api/documents/{document_id}/deadline")
def deadline(
    document_id: Id, body: DeadlineIn, actor: CurrentActor, request: Request
) -> DocumentOut:
    document = _flow(request).move_deadline(document_id, actor, body.deadline)
    book_: CaseBook = request.app.state.cases
    return DocumentOut.of(document, book_.filings_of([document_id]).get(document_id))


@router.get("/api/calendar")
def calendar(actor: CurrentActor, request: Request, start: date, end: date) -> list[DocumentOut]:
    """Open incoming ones due in [start, end] (rules 4–6)."""
    _period(start, end)
    return [DocumentOut.of(d) for d in _flow(request).due(actor, start, end)]


# --- «Статистика» ---


class PersonStatOut(BaseModel):
    person: PersonOut
    received: int
    on_time: int
    late: int
    overdue: int


class ResultStatOut(BaseModel):
    name: str  # «Без результату» for none
    count: int


class StatsOut(BaseModel):
    incoming: int
    prepared: int
    closed: int
    people: list[PersonStatOut]
    results: list[ResultStatOut]  # most first


def _results(report: Report, names: dict[int, str]) -> list[ResultStatOut]:
    return [
        ResultStatOut(name=names.get(i, "Без результату") if i else "Без результату", count=n)
        for i, n in report.results.most_common()
    ]


@router.get("/api/stats")
def stats(actor: CurrentActor, request: Request, start: date, end: date) -> StatsOut:
    _period(start, end)
    report, _, names = _flow(request).report(actor, start, end)
    return StatsOut(
        incoming=report.incoming,
        prepared=report.prepared,
        closed=report.closed,
        people=[
            PersonStatOut(
                person=PersonOut.of(c.person),
                received=c.received,
                on_time=c.on_time,
                late=c.late,
                overdue=c.overdue,
            )
            for c in report.people
        ],
        results=_results(report, names),
    )


@router.get("/api/stats.xlsx")
def stats_file(actor: CurrentActor, request: Request, start: date, end: date) -> Response:
    _period(start, end)
    report, documents, names = _flow(request).report(actor, start, end)
    people = ((c.person.name, c.received, c.on_time, c.late, c.overdue) for c in report.people)
    results = ((r.name, r.count) for r in _results(report, names))
    rows = (
        (
            "Підготовлений" if d.state is State.PREPARED else "Вхідний",
            d.number,
            _dmy(d.doc_date),
            d.fields.summary,
            d.executor.name if d.executor else "",
            "" if d.state is State.PREPARED else _dmy(d.due),
            d.state.label,
            names.get(d.fields.result_id or 0, ""),
            "так" if d.urgent else "",
        )
        for d in documents
    )
    content = book(
        [
            ("По людях", ["Хто", "Отримав", "Вчасно", "Із запізненням", "Прострочено"], people),
            ("По результатах", ["Результат", "Скільки"], results),
            (
                "Документи",
                [
                    "Вид",
                    "№",
                    "Дата",
                    "Стислий зміст",
                    "Виконавець",
                    "Строк",
                    "Стан",
                    "Результат",
                    "Терміново",
                ],
                rows,
            ),
        ]
    )
    return xlsx(content, f"statystyka-{start:%Y%m%d}-{end:%Y%m%d}.xlsx")


# --- «Звірка» ---


class MarkOut(BaseModel):
    found: bool
    comment: str
    by: str
    at: datetime

    @classmethod
    def of(cls, mark: Mark) -> MarkOut:
        return cls(found=mark.found, comment=mark.comment, by=mark.by, at=mark.at)


class ReconcileRowOut(BaseModel):
    document: DocumentOut
    mark: MarkOut | None


@router.get("/api/reconcile")
def reconcile(actor: CurrentActor, request: Request) -> list[ReconcileRowOut]:
    return [
        ReconcileRowOut(
            document=DocumentOut.of(r.document, r.filed),
            mark=MarkOut.of(r.mark) if r.mark else None,
        )
        for r in _reconciliation(request).rows(actor)
    ]


class MarkIn(BaseModel):
    found: bool
    comment: str = Field(default="", max_length=500)


@router.put("/api/reconcile/{document_id}")
def mark(document_id: Id, body: MarkIn, actor: CurrentActor, request: Request) -> MarkOut:
    return MarkOut.of(_reconciliation(request).mark(actor, document_id, body.found, body.comment))


@router.get("/api/reconcile.xlsx")
def reconcile_file(actor: CurrentActor, request: Request) -> Response:
    rows = _reconciliation(request).rows(actor)
    header = [
        "№",
        "Дата",
        "Стислий зміст",
        "Виконавець",
        "Справа",
        "Том",
        "Аркуші",
        "Де зараз",
        "Відповідальний",
        "Звірка",
        "Коментар",
        "Хто звіряв",
    ]
    content = book([("Звірка", header, (_reconcile_row(r) for r in rows))])
    return xlsx(content, f"zvirka-{date.today():%Y%m%d}.xlsx")


def _reconcile_row(r: Row) -> tuple[str | int | None, ...]:
    d: Document = r.document
    filing, case = r.filed if r.filed else (None, None)
    said = "" if r.mark is None else "є" if r.mark.found else "не знайдено"
    return (
        d.number,
        _dmy(d.doc_date),
        d.fields.summary,
        d.executor.name if d.executor else "",
        case.number if case else "",
        filing.volume if filing else None,
        filing.sheets if filing else "",
        filing.location.label if filing else "не долучено до справи",
        case.responsible.name if case else "",
        said,
        r.mark.comment if r.mark else "",
        r.mark.by if r.mark else "",
    )


def _dmy(day: date) -> str:
    return f"{day:%d.%m.%Y}"
