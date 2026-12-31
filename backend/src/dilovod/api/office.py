"""Lists, registration, підготовлені and справи (docs/contracts/prepared-and-cases.md).
Who may see or do what is decided in the domain, for every request."""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, Field

from dilovod.api.deps import CurrentActor
from dilovod.api.documents import DocumentOut, Id, PersonOut
from dilovod.api.files import xlsx
from dilovod.application.cases import CaseBook, CaseView
from dilovod.application.documents import DocumentFlow
from dilovod.application.excel import book as workbook
from dilovod.application.undo import Undo
from dilovod.domain.audit import AuditAction
from dilovod.domain.cases import Location
from dilovod.domain.documents import DocKind, Document, Fields
from dilovod.domain.errors import InputError
from dilovod.infrastructure.db.documents import Filter

router = APIRouter(tags=["office"])


def _flow(request: Request) -> DocumentFlow:
    flow: DocumentFlow = request.app.state.documents
    return flow


def _book(request: Request) -> CaseBook:
    book: CaseBook = request.app.state.cases
    return book


class PersonPick(PersonOut):
    role: str  # superchief | chief | user
    load: int  # documents «В роботі»; 0 for everybody unless a начальник asks


@router.get("/api/people")
def people(actor: CurrentActor, request: Request) -> list[PersonPick]:
    """Whom one can pick in a розпис, as an executor, a начальник or a відповідальний."""
    return [
        PersonPick(id=p.id, name=p.name, role=p.role.value, load=load)
        for p, load in _flow(request).people(actor)
    ]


def _filter(
    kind: DocKind | None = None,
    tab: Literal[
        "all", "open", "today", "unassigned", "late", "work", "review", "closed", "prepared"
    ] = "all",
    q: Annotated[str, Query(max_length=200)] = "",
    who: Annotated[list[Id] | None, Query(max_length=100)] = None,
    start: date | None = None,
    end: date | None = None,
    sort: Literal["state", "number", "date", "summary", "who", "due", "case"] = "state",
    desc: bool = False,
) -> Filter:
    return Filter(kind, tab, q, tuple(who or ()), start, end, sort, desc)


Wanted = Annotated[Filter, Depends(_filter)]


class PageOut(BaseModel):
    rows: list[DocumentOut]
    counts: dict[str, int]  # every tab's number; the picked tab's is the length of the list


def _with_filings(request: Request, found: list[Document]) -> list[DocumentOut]:
    filed = _book(request).filings_of([d.id for d in found])
    return [DocumentOut.of(d, filed.get(d.id)) for d in found]


@router.get("/api/documents")
def documents(
    actor: CurrentActor,
    request: Request,
    wanted: Wanted,
    page: Annotated[int, Query(ge=0, le=100_000)] = 0,
    per: Annotated[int, Query(ge=1, le=100)] = 20,
) -> PageOut:
    """«Реєстр» (redesign.md, rules 7–8): everything the person sees, a page at a time."""
    found, counts = _flow(request).find(actor, wanted, page, per)
    return PageOut(rows=_with_filings(request, found), counts=counts)


@router.get("/api/documents.xlsx")
def documents_file(actor: CurrentActor, request: Request, wanted: Wanted) -> Response:
    """The same filter, every page."""
    found, _ = _flow(request).find(actor, wanted)
    header = ["Вид", "№", "Дата", "Стислий зміст", "Виконавець", "Строк", "Справа"]
    rows = (
        (
            "Підготовлений" if d.kind == "prepared" else "Вхідний",
            d.number,
            f"{d.doc_date:%d.%m.%Y}",
            d.summary,
            d.executor.name if d.executor else "",
            "" if d.kind == "prepared" else f"{d.dept_deadline or d.super_deadline:%d.%m.%Y}",
            d.filing.case_number if d.filing else "",
            d.state_label,
            "так" if d.urgent else "",
        )
        for d in _with_filings(request, found)
    )
    content = workbook([("Реєстр", [*header, "Стан", "Терміново"], rows)])
    return xlsx(content, f"reiestr-{date.today():%Y%m%d}.xlsx")


@router.get("/api/desk")
def desk(actor: CurrentActor, request: Request) -> list[DocumentOut]:
    """«Робочий стіл»: every open one the person has to do with."""
    return _with_filings(request, _flow(request).desk(actor))


class LoadOut(BaseModel):
    person: PersonOut
    work: int
    late: int
    review: int
    closed: int
    on_time: int


@router.get("/api/workload")
def workload(
    actor: CurrentActor, request: Request, start: date | None = None, end: date | None = None
) -> list[LoadOut]:
    """«Люди» in «Реєстр»: now, and closed in the period."""
    return [
        LoadOut(
            person=PersonOut.of(x.person),
            work=x.work,
            late=x.late,
            review=x.review,
            closed=x.closed,
            on_time=x.on_time,
        )
        for x in _flow(request).workload(actor, start, end)
    ]


# --- the bell (redesign.md, rules 14–16) ---


class LineOut(BaseModel):
    id: int
    document_id: int
    number: str
    title: str
    summary: str
    at: datetime
    read: bool
    level: str


class BellOut(BaseModel):
    unread: int
    lines: list[LineOut]


@router.get("/api/notifications")
def notifications(actor: CurrentActor, request: Request) -> BellOut:
    unread, lines = _flow(request).bell(actor)
    return BellOut(
        unread=unread,
        lines=[
            LineOut(
                id=x.id,
                document_id=x.document_id,
                number=x.number,
                title=x.title,
                summary=x.summary,
                at=x.at,
                read=x.read,
                level=x.level,
            )
            for x in lines
        ],
    )


class ReadIn(BaseModel):
    """Neither id nor document_id: «Прочитати всі»."""

    id: Id | None = None
    document_id: Id | None = None
    read: bool = True  # false: back to unread, one line only


@router.post("/api/notifications/read", status_code=204)
def notifications_read(body: ReadIn, actor: CurrentActor, request: Request) -> None:
    if not body.read and body.id is None:
        raise InputError("Непрочитаним роблять одне сповіщення.")
    _flow(request).bell_read(actor, body.id, body.document_id, body.read)


class RegisterIn(BaseModel):
    number: str = Field(max_length=200)
    doc_date: date
    resolution_id: Id | None = None
    super_deadline: date
    addressee_ids: list[Id] = Field(max_length=50)
    urgent: bool = False  # «Терміново» (stages4-7.md, rule 1)
    summary: str = ""


@router.post("/api/documents", status_code=201)
def register(body: RegisterIn, actor: CurrentActor, request: Request) -> DocumentOut:
    return DocumentOut.of(
        _flow(request).register(
            actor,
            body.number,
            body.doc_date,
            body.resolution_id,
            body.super_deadline,
            body.addressee_ids,
            body.urgent,
            body.summary,
        )
    )


class PreparedIn(BaseModel):
    """«412» or «13/412»; the rest as the executor's form."""

    number: str = Field(default="", max_length=200)  # ignored when changing
    doc_date: date
    chief_id: Id
    classification_id: Id | None = None
    summary: str = ""
    copy_number: str = ""
    sheets: int | None = None

    def fields(self) -> Fields:
        return Fields(self.classification_id, self.summary, self.copy_number, self.sheets)


@router.post("/api/prepared", status_code=201)
def create_prepared(body: PreparedIn, actor: CurrentActor, request: Request) -> DocumentOut:
    flow = _flow(request)
    return DocumentOut.of(
        flow.create_prepared(actor, body.number, body.doc_date, body.chief_id, body.fields())
    )


@router.put("/api/prepared/{document_id}")
def edit_prepared(
    document_id: Id, body: PreparedIn, actor: CurrentActor, request: Request
) -> DocumentOut:
    document = _flow(request).edit_prepared(
        document_id, actor, body.doc_date, body.chief_id, body.fields()
    )
    return DocumentOut.of(document, _book(request).filings_of([document_id]).get(document_id))


# --- справи ---


class CaseOut(BaseModel):
    id: int
    number: str
    title: str
    classification_id: int | None
    responsible: PersonOut
    waiting: int  # documents still without том or sheets
    count: int


class CaseEntryOut(BaseModel):
    document_id: int
    number: str
    doc_date: date
    volume: int | None
    sheets: str
    location: str
    location_label: str
    summary: str | None  # None: he may not see the document itself


class CaseCardOut(CaseOut):
    entries: list[CaseEntryOut]


def _case(view: CaseView) -> CaseOut:
    c = view.case
    return CaseOut(
        id=c.id,
        number=c.number,
        title=c.title,
        classification_id=c.classification_id,
        responsible=PersonOut.of(c.responsible),
        waiting=view.waiting,
        count=view.count,
    )


@router.get("/api/cases")
def cases(actor: CurrentActor, request: Request) -> list[CaseOut]:
    """«Справи»: those the person sees (rule 16)."""
    return [_case(v) for v in _book(request).visible(actor)]


class CaseIn(BaseModel):
    number: str = Field(max_length=200)
    title: str = Field(default="", max_length=600)
    responsible_id: Id | None = None  # the суперначальник's choice; anybody else: himself


@router.post("/api/cases", status_code=201)
def start_case(body: CaseIn, actor: CurrentActor, request: Request) -> CaseCardOut:
    case = _book(request).start(actor, body.number, body.title, body.responsible_id)
    return case_card(case.id, actor, request)


class CaseChoice(BaseModel):
    id: int
    number: str
    title: str


@router.get("/api/cases/choices")
def case_choices(actor: CurrentActor, request: Request) -> list[CaseChoice]:
    """Every справа's № and name, to file a document into one: the номенклатура is not secret,
    what is filed in a справа is."""
    return [CaseChoice(id=c.id, number=c.number, title=c.title) for c in _book(request).choices()]


@router.get("/api/cases/{case_id}")
def case_card(case_id: Id, actor: CurrentActor, request: Request) -> CaseCardOut:
    view = _book(request).get(case_id, actor)
    return CaseCardOut(
        **_case(view).model_dump(),
        entries=[
            CaseEntryOut(
                document_id=e.document_id,
                number=e.number,
                doc_date=e.doc_date,
                volume=e.filing.volume,
                sheets=e.filing.sheets,
                location=e.filing.location.value,
                location_label=e.filing.location.label,
                summary=e.summary,
            )
            for e in view.entries
        ],
    )


class ResponsibleIn(BaseModel):
    user_id: Id


@router.put("/api/cases/{case_id}/responsible")
def set_responsible(
    case_id: Id, body: ResponsibleIn, actor: CurrentActor, request: Request
) -> CaseCardOut:
    _book(request).set_responsible(case_id, actor, body.user_id)
    return case_card(case_id, actor, request)


class FileIn(BaseModel):
    """A справа from the list (``case_id``), or a new one: ``number`` and ``title``."""

    case_id: Id | None = None
    number: str = Field(default="", max_length=200)
    title: str = Field(default="", max_length=600)
    classification_id: Id | None = None


@router.put("/api/documents/{document_id}/case")
def file_document(
    document_id: Id, body: FileIn, actor: CurrentActor, request: Request
) -> DocumentOut:
    book = _book(request)
    book.file(document_id, actor, body.case_id, body.number, body.title, body.classification_id)
    document = _flow(request).get(document_id, actor)
    return DocumentOut.of(document, book.filings_of([document_id]).get(document_id))


class FilingIn(BaseModel):
    volume: int | None
    sheets: str = Field(max_length=100)
    location: Location = Location.IN_CASE


@router.put("/api/documents/{document_id}/filing", status_code=204)
def fill_filing(document_id: Id, body: FilingIn, actor: CurrentActor, request: Request) -> None:
    _book(request).fill(document_id, actor, body.volume, body.sheets, body.location)


class UndoIn(BaseModel):
    action: AuditAction  # the action the toast offers to undo: a later one is not undone by it


@router.post("/api/documents/{document_id}/undo", response_model=None)
def undo(
    document_id: Id, body: UndoIn, actor: CurrentActor, request: Request
) -> DocumentOut | Response:
    """«Скасувати» (stage2-roles.md, rules 9–13); 204: the undone one was the registration."""
    undo_: Undo = request.app.state.undo
    document = undo_.last(document_id, actor, body.action)
    if document is None:
        return Response(status_code=204)
    return DocumentOut.of(document, _book(request).filings_of([document_id]).get(document_id))
