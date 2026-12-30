"""Lists, registration, підготовлені and справи (docs/contracts/prepared-and-cases.md).
Who may see or do what is decided in the domain, for every request."""

from __future__ import annotations

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query, Request, Response
from pydantic import BaseModel, Field

from dilovod.api.deps import CurrentActor
from dilovod.api.documents import DocumentOut, Id, PersonOut
from dilovod.application.cases import CaseBook, CaseView
from dilovod.application.documents import DocumentFlow
from dilovod.application.undo import Undo
from dilovod.domain.audit import AuditAction
from dilovod.domain.cases import Location
from dilovod.domain.documents import Fields

router = APIRouter(tags=["office"])


def _flow(request: Request) -> DocumentFlow:
    flow: DocumentFlow = request.app.state.documents
    return flow


def _book(request: Request) -> CaseBook:
    book: CaseBook = request.app.state.cases
    return book


class PersonPick(PersonOut):
    role: str  # superchief | chief | user


@router.get("/api/people")
def people(actor: CurrentActor, request: Request) -> list[PersonPick]:
    """Whom one can pick in a розпис, as an executor, a начальник or a відповідальний."""
    return [PersonPick(id=p.id, name=p.name, role=p.role.value) for p in _flow(request).people()]


@router.get("/api/documents")
def documents(
    actor: CurrentActor,
    request: Request,
    mine: bool = False,
    q: Annotated[str, Query(max_length=200)] = "",
) -> list[DocumentOut]:
    """«Документи» (everything the person sees) or «Мої документи» (``mine``: his to do)."""
    found = _flow(request).visible(actor, mine=mine, query=q)
    filed = _book(request).filings_of([d.id for d in found])
    return [DocumentOut.of(d, filed.get(d.id)) for d in found]


class RegisterIn(BaseModel):
    number: str = Field(max_length=200)
    doc_date: date
    resolution_id: Id | None = None
    super_deadline: date
    addressee_ids: list[Id] = Field(max_length=50)
    urgent: bool = False  # «Терміново» (stages4-7.md, rule 1)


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


class CaseEntryOut(BaseModel):
    document_id: int
    number: str
    doc_date: date
    volume: int | None
    sheets: str
    location: str
    location_label: str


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
    )


@router.get("/api/cases")
def cases(actor: CurrentActor, request: Request) -> list[CaseOut]:
    """«Справи»: those the person sees (rule 16)."""
    return [_case(v) for v in _book(request).visible(actor)]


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
