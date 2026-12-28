"""One document and what people do with it (docs/contracts/two-chiefs.md). Who may do what is
decided in the domain, for every request; registration and lists come with their own contracts."""

from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter, Request
from pydantic import BaseModel

from dilovod.api.deps import CurrentActor
from dilovod.application.documents import DocumentFlow
from dilovod.domain.documents import Document, Person

router = APIRouter(prefix="/api/documents/{document_id}", tags=["documents"])


class PersonOut(BaseModel):
    id: int
    name: str

    @classmethod
    def of(cls, person: Person) -> PersonOut:
        return cls(id=person.id, name=person.name)


class DocumentOut(BaseModel):
    id: int
    number: str
    doc_date: date
    super_deadline: date
    addressees: list[PersonOut]
    chief: PersonOut | None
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

    @classmethod
    def of(cls, document: Document) -> DocumentOut:
        return cls(
            id=document.id,
            number=document.number,
            doc_date=document.doc_date,
            super_deadline=document.super_deadline,
            addressees=[PersonOut.of(p) for p in document.addressees],
            chief=PersonOut.of(document.chief) if document.chief else None,
            executor=PersonOut.of(document.executor) if document.executor else None,
            dept_deadline=document.dept_deadline,
            state=document.state.value,
            state_label=document.state.label,
            classification_id=document.classification_id,
            summary=document.summary,
            copy_number=document.copy_number,
            sheets=document.sheets,
            note=document.note,
            done_at=document.done_at,
        )


class AssignIn(BaseModel):
    executor_id: int
    dept_deadline: date | None = None


class ReassignIn(BaseModel):
    executor_id: int


class FieldsIn(BaseModel):
    """A field that is absent (or null) stays as it is."""

    classification_id: int | None = None
    summary: str | None = None
    copy_number: str | None = None
    sheets: int | None = None


class NoteIn(BaseModel):
    text: str


def _flow(request: Request) -> DocumentFlow:
    flow: DocumentFlow = request.app.state.documents
    return flow


@router.get("")
def card(document_id: int, actor: CurrentActor, request: Request) -> DocumentOut:
    return DocumentOut.of(_flow(request).get(document_id, actor))


@router.post("/assign")
def assign(document_id: int, body: AssignIn, actor: CurrentActor, request: Request) -> DocumentOut:
    """The first executor; one's own id: «Виконаю сам»."""
    flow = _flow(request)
    return DocumentOut.of(flow.assign(document_id, actor, body.executor_id, body.dept_deadline))


@router.post("/reassign")
def reassign(
    document_id: int, body: ReassignIn, actor: CurrentActor, request: Request
) -> DocumentOut:
    return DocumentOut.of(_flow(request).reassign(document_id, actor, body.executor_id))


@router.patch("")
def fill(document_id: int, body: FieldsIn, actor: CurrentActor, request: Request) -> DocumentOut:
    return DocumentOut.of(_flow(request).fill(document_id, actor, **body.model_dump()))


@router.post("/complete")
def complete(document_id: int, actor: CurrentActor, request: Request) -> DocumentOut:
    return DocumentOut.of(_flow(request).complete(document_id, actor))


@router.post("/approve")
def approve(document_id: int, actor: CurrentActor, request: Request) -> DocumentOut:
    return DocumentOut.of(_flow(request).approve(document_id, actor))


@router.post("/return")
def send_back(document_id: int, body: NoteIn, actor: CurrentActor, request: Request) -> DocumentOut:
    return DocumentOut.of(_flow(request).send_back(document_id, actor, body.text))


@router.post("/reopen")
def reopen(document_id: int, body: NoteIn, actor: CurrentActor, request: Request) -> DocumentOut:
    return DocumentOut.of(_flow(request).reopen(document_id, actor, body.text))
