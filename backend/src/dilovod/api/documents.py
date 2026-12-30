"""One document and what people do with it (docs/contracts/two-chiefs.md). Who may do what is
decided in the domain, for every request; registration and lists come with their own contracts."""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from dilovod.api.deps import CurrentActor
from dilovod.api.schemas import ACTION_LABELS
from dilovod.application.cases import CaseBook
from dilovod.application.documents import DocumentFlow
from dilovod.domain.cases import Case, Filing
from dilovod.domain.documents import Document, Person

router = APIRouter(prefix="/api/documents/{document_id}", tags=["documents"])

Id = Annotated[int, Field(ge=1, le=2**31 - 1)]  # what an INTEGER column holds


class PersonOut(BaseModel):
    id: int
    name: str

    @classmethod
    def of(cls, person: Person) -> PersonOut:
        return cls(id=person.id, name=person.name)


class FilingOut(BaseModel):
    case_id: int
    case_number: str
    case_title: str
    responsible: PersonOut
    volume: int | None  # None: «—», the відповідальний has not filled it
    sheets: str
    location: str
    location_label: str

    @classmethod
    def of(cls, filing: Filing, case: Case) -> FilingOut:
        return cls(
            case_id=case.id,
            case_number=case.number,
            case_title=case.title,
            responsible=PersonOut.of(case.responsible),
            volume=filing.volume,
            sheets=filing.sheets,
            location=filing.location.value,
            location_label=filing.location.label,
        )


class DocumentOut(BaseModel):
    id: int
    kind: str  # incoming | prepared
    number: str
    doc_date: date
    super_deadline: date
    addressees: list[PersonOut]  # the розпис
    chief: PersonOut | None  # who of them reviews
    executor: PersonOut | None
    dept_deadline: date | None
    state: str
    state_label: str
    classification_id: int | None
    summary: str
    copy_number: str
    sheets: int | None
    note: str
    done_at: datetime | None
    resolution_id: int | None
    result_id: int | None
    prepared_id: int | None
    filing: FilingOut | None = None
    urgent: bool = False
    helpers: list[PersonOut] = []  # помічники
    summary_editor: PersonOut | None = None  # «ред.»: he changed the зміст after its author

    @classmethod
    def of(cls, document: Document, filed: tuple[Filing, Case] | None = None) -> DocumentOut:
        return cls(
            id=document.id,
            kind=document.kind.value,
            number=document.number,
            doc_date=document.doc_date,
            super_deadline=document.super_deadline,
            addressees=[PersonOut.of(p) for p in document.addressees],
            chief=PersonOut.of(document.leader) if document.leader else None,
            executor=PersonOut.of(document.executor) if document.executor else None,
            dept_deadline=document.dept_deadline,
            state=document.state.value,
            state_label=document.state.label,
            classification_id=document.fields.classification_id,
            summary=document.fields.summary,
            copy_number=document.fields.copy_number,
            sheets=document.fields.sheets,
            note=document.note,
            done_at=document.done_at,
            resolution_id=document.resolution_id,
            result_id=document.fields.result_id,
            prepared_id=document.fields.prepared_id,
            filing=FilingOut.of(*filed) if filed else None,
            urgent=document.urgent,
            helpers=[PersonOut.of(p) for p in document.helpers],
            summary_editor=PersonOut.of(document.summary_editor)
            if document.summary_editor
            else None,
        )


class AssignIn(BaseModel):
    executor_id: Id
    dept_deadline: date | None = None  # for an employee; absent: as it was


class FirstAssignIn(AssignIn):
    helper_ids: list[Id] = Field(default=[], max_length=50)


class HelpersIn(BaseModel):
    helper_ids: list[Id] = Field(max_length=50)


class FieldsIn(BaseModel):
    """Only what changed: a field that is not sent stays; an emptied one is null or ""."""

    classification_id: Id | None = None
    summary: str = ""
    copy_number: str = ""
    sheets: int | None = None
    result_id: Id | None = None
    prepared_id: Id | None = None


class HistoryOut(BaseModel):
    at: datetime
    name: str
    label: str
    details: str


class NoteIn(BaseModel):
    text: str


def _flow(request: Request) -> DocumentFlow:
    flow: DocumentFlow = request.app.state.documents
    return flow


def _out(request: Request, document: Document) -> DocumentOut:
    book: CaseBook = request.app.state.cases
    return DocumentOut.of(document, book.filings_of([document.id]).get(document.id))


@router.get("")
def card(document_id: Id, actor: CurrentActor, request: Request) -> DocumentOut:
    return _out(request, _flow(request).get(document_id, actor))


@router.get("/history")
def history(document_id: Id, actor: CurrentActor, request: Request) -> list[HistoryOut]:
    """The card's «Журнал»."""
    return [
        HistoryOut(
            at=at,
            name=name,
            label=ACTION_LABELS.get(event.action, event.action.value),
            details=event.details,
        )
        for at, name, event in _flow(request).history(document_id, actor)
    ]


@router.post("/assign")
def assign(
    document_id: Id, body: FirstAssignIn, actor: CurrentActor, request: Request
) -> DocumentOut:
    """The first executor and his помічники; one's own id: «Виконаю сам»."""
    document = _flow(request).assign(
        document_id, actor, body.executor_id, body.dept_deadline, body.helper_ids
    )
    return _out(request, document)


@router.put("/helpers")
def helpers(document_id: Id, body: HelpersIn, actor: CurrentActor, request: Request) -> DocumentOut:
    return _out(request, _flow(request).set_helpers(document_id, actor, body.helper_ids))


@router.post("/reassign")
def reassign(document_id: Id, body: AssignIn, actor: CurrentActor, request: Request) -> DocumentOut:
    flow = _flow(request)
    return _out(request, flow.reassign(document_id, actor, body.executor_id, body.dept_deadline))


@router.put("/fields")
def fill(document_id: Id, body: FieldsIn, actor: CurrentActor, request: Request) -> DocumentOut:
    return _out(
        request, _flow(request).fill(document_id, actor, body.model_dump(exclude_unset=True))
    )


@router.post("/complete")
def complete(document_id: Id, actor: CurrentActor, request: Request) -> DocumentOut:
    return _out(request, _flow(request).complete(document_id, actor))


@router.post("/approve")
def approve(document_id: Id, actor: CurrentActor, request: Request) -> DocumentOut:
    return _out(request, _flow(request).approve(document_id, actor))


@router.post("/return")
def send_back(document_id: Id, body: NoteIn, actor: CurrentActor, request: Request) -> DocumentOut:
    return _out(request, _flow(request).send_back(document_id, actor, body.text))


@router.post("/reopen")
def reopen(document_id: Id, body: NoteIn, actor: CurrentActor, request: Request) -> DocumentOut:
    return _out(request, _flow(request).reopen(document_id, actor, body.text))
