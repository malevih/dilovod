"""Справи and filing documents into them (docs/contracts/prepared-and-cases.md, rules 12–16)."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import UTC, date, datetime

from sqlalchemy.orm import Session, sessionmaker

from dilovod.domain import cases as rules
from dilovod.domain import documents as document_rules
from dilovod.domain.audit import Actor, AuditAction, Role
from dilovod.domain.cases import Case, Filing, Location
from dilovod.domain.dictionaries import Kind
from dilovod.domain.errors import InputError
from dilovod.infrastructure.db.accounts import Accounts
from dilovod.infrastructure.db.cases import Cases, filing_snapshot
from dilovod.infrastructure.db.dictionaries import Dictionaries
from dilovod.infrastructure.db.documents import Documents
from dilovod.infrastructure.db.session import NotFoundError, transaction


@dataclass(frozen=True, slots=True)
class CaseEntry:
    """One document as the справа shows it: № and date also to its відповідальний."""

    document_id: int
    number: str
    doc_date: date
    filing: Filing
    summary: str | None = None  # None: the person may not see the document itself


@dataclass(frozen=True, slots=True)
class CaseView:
    case: Case
    waiting: int  # documents without том or sheets
    count: int = 0
    entries: tuple[CaseEntry, ...] = ()


class CaseBook:
    def __init__(self, sessions: sessionmaker[Session]) -> None:
        self.sessions = sessions

    def visible(self, actor: Actor) -> list[CaseView]:
        with transaction(self.sessions) as session:
            cases = Cases(session)
            found = cases.visible(actor)
            numbers = cases.numbers([c.id for c in found], actor)
            return [CaseView(c, *numbers.get(c.id, (0, 0))) for c in found]

    def get(self, case_id: int, actor: Actor) -> CaseView:
        with transaction(self.sessions) as session:
            cases = Cases(session)
            case = _visible(cases.get(case_id), actor)
            entries = tuple(
                CaseEntry(
                    d.id,
                    d.number,
                    d.doc_date,
                    filing,
                    d.fields.summary if document_rules.sees(d, actor) else None,
                )
                for filing, d in cases.in_case(case_id, actor)
            )
            waiting = sum(e.filing.waiting for e in entries)
            return CaseView(case, waiting, len(entries), entries)

    def start(self, actor: Actor, number: str, title: str, responsible_id: int | None) -> Case:
        """«Нова справа» without a document (redesign.md, rule 12). The суперначальник says who
        answers for it; anybody else answers himself."""
        with transaction(self.sessions) as session:
            documents, cases = Documents(session), Cases(session)
            me = documents.person(actor.user_id or 0)
            if me is None:
                raise InputError("Оберіть відповідального зі списку.")
            case = rules.new_case(actor, me, number, title, None)
            if me.role is Role.SUPERCHIEF:
                person = documents.person(responsible_id or 0)
                if person is None:
                    raise InputError("Оберіть відповідального зі списку.")
                case = rules.change_responsible(case, actor, person)
            case = cases.add(case)
            words = f"№ {case.number} {case.title}".strip()
            Accounts(session).record(
                actor.event(AuditAction.CASE_CREATED, f"case:{case.id}", words)
            )
            return case

    def file(
        self,
        document_id: int,
        actor: Actor,
        case_id: int | None = None,
        new_number: str = "",
        new_title: str = "",
        classification_id: int | None = None,
    ) -> Filing:
        """Into a справа chosen from the list, or a new one that the person starts (rule 13)."""
        with transaction(self.sessions) as session:
            documents, cases = Documents(session), Cases(session)
            document = documents.get(document_id, lock=True)
            if not document_rules.sees(document, actor):
                raise NotFoundError(f"document {document_id}")
            current = cases.filing(document_id, lock=True)
            accounts = Accounts(session)
            started: int | None = None
            if case_id is None:
                me = documents.person(actor.user_id or 0)
                if me is None:
                    raise InputError("Оберіть справу зі списку.")
                if classification_id is not None:
                    _check_classification(session, classification_id)
                case = rules.new_case(actor, me, new_number, new_title, classification_id)
                if existing := cases.find(case.number):
                    case = existing
                else:
                    rules.file(document, actor, case, current, datetime.now(UTC))  # may refuse
                    case = cases.add(case)
                    started = case.id
                    accounts.record(
                        actor.event(
                            AuditAction.CASE_CREATED,
                            f"case:{case.id}",
                            f"№ {case.number} {case.title}".strip(),
                        )
                    )
            else:
                case = cases.get(case_id)
            filing = rules.file(document, actor, case, current, datetime.now(UTC))
            if filing != current:
                cases.put(filing)
                accounts.record(
                    actor.event(
                        AuditAction.DOCUMENT_FILED,
                        f"document:{document_id}",
                        f"№ {document.number} → справа № {case.number}",
                        json.dumps({"filing": filing_snapshot(current), "case_started": started}),
                    )
                )
            return filing

    def fill(
        self, document_id: int, actor: Actor, volume: int | None, sheets: str, location: Location
    ) -> Filing:
        with transaction(self.sessions) as session:
            cases = Cases(session)
            before = cases.filing(document_id, lock=True)
            if before is None:
                raise NotFoundError(f"filing {document_id}")
            case = _visible(cases.get(before.case_id), actor)
            after = rules.fill_filing(before, case, actor, volume, sheets, location)
            if after != before:
                cases.put(after)
                number = Documents(session).names({document_id}).get(document_id, "")
                words = (
                    f"№ {number}, справа № {case.number}: том {after.volume or '—'}, "
                    f"аркуші {after.sheets or '—'}, {after.location.label.lower()}"
                )
                Accounts(session).record(
                    actor.event(
                        AuditAction.FILING_CHANGED,
                        f"document:{document_id}",
                        words,
                        json.dumps({"filing": filing_snapshot(before)}),
                    )
                )
            return after

    def set_responsible(self, case_id: int, actor: Actor, user_id: int) -> Case:
        with transaction(self.sessions) as session:
            cases = Cases(session)
            before = cases.get(case_id, lock=True)
            person = Documents(session).person(user_id)
            if person is None:
                raise InputError("Оберіть відповідального зі списку.")
            after = rules.change_responsible(before, actor, person)
            if after.responsible.id == before.responsible.id:
                return before
            cases.set_responsible(after)
            Accounts(session).record(
                actor.event(
                    AuditAction.CASE_CHANGED,
                    f"case:{case_id}",
                    f"№ {after.number}: {before.responsible.name} → {person.name}",
                )
            )
            return cases.get(case_id)

    def choices(self) -> list[Case]:
        with transaction(self.sessions) as session:
            return Cases(session).all()

    def filings_of(self, document_ids: list[int]) -> dict[int, tuple[Filing, Case]]:
        with transaction(self.sessions) as session:
            return Cases(session).filings_of(document_ids)


def _visible(case: Case, actor: Actor) -> Case:
    if not rules.sees_case(case, actor):
        raise NotFoundError(f"case {case.id}")
    return case


def _check_classification(session: Session, item_id: int) -> None:
    if item_id not in {i.id for i in Dictionaries(session).items(Kind.CLASSIFICATION)}:
        raise InputError("Оберіть гриф зі списку.")
