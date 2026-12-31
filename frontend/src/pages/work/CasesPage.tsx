/* «Справи» (redesign.md, rule 12): the справи on the left, what is filed in the open one on the
   right; its відповідальний fills том, аркуші and where the copy is right in the row. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, type CaseCard, type CaseEntry, type CaseRow, type Location, type PersonPick, type User } from "../../api";
import { ListTable, NothingFound, useList, type Column } from "../../components/DataTable";
import { OVERSEER, Problem } from "../../components/DocCard";
import { Field, TextField } from "../../components/form";
import { useAction, useForm, useFresh, useNewest, useOffice } from "../../components/hooks";
import { useUndo } from "../../components/Undo";
import { ClearButton, Loading, Modal, SearchBox, Strip } from "../../components/ui";
import { dmy, docNo, message } from "../../lib";
import { Page } from "./Page";

const LOCATIONS: [Location, string][] = [
  ["in_case", "У справі"],
  ["withdrawn", "Вилучено"],
  ["transferred", "Передано"],
  ["destroyed", "Знищено"],
];
type Tab = "" | "mine" | "wait";
const none: CaseEntry[] = [];
const entryText = (e: CaseEntry) => `${e.number} ${e.summary ?? ""}`;

export default function CasesPage({ user }: { user: User }) {
  const { people } = useOffice();
  const [cases, setCases] = useState<CaseRow[] | null>(null);
  const [params] = useSearchParams();
  const wanted = Number(params.get("case")) || null; // from Ctrl+K
  const [open, setOpen] = useState<number | null>(wanted);
  useEffect(() => {
    if (wanted) setOpen(wanted);
  }, [wanted]);
  const [card, setCard] = useState<CaseCard | null>(null);
  const [failed, setFailed] = useState("");
  const [tab, setTab] = useState<Tab>("");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const load = useCallback(async () => {
    try {
      const found = await api.cases();
      setCases(found);
      setFailed("");
      setOpen((o) => o ?? found[0]?.id ?? null);
    } catch (e) {
      setFailed(message(e));
    }
  }, []);
  useFresh(load);
  const newest = useNewest();
  const loadCard = useCallback(async () => {
    if (open) await newest(api.caseCard(open), setCard, setFailed);
  }, [open, newest]);
  useEffect(() => void loadCard(), [loadCard]);

  const TEST: Record<Tab, (c: CaseRow) => boolean> = { "": () => true, mine: (c) => c.responsible.id === user.id, wait: (c) => c.waiting > 0 };
  const text = q.trim().toLowerCase();
  const shown = (cases ?? []).filter((c) => TEST[tab](c) && `${c.number} ${c.title} ${c.responsible.name}`.toLowerCase().includes(text));
  const n = (t: Tab) => (cases ?? []).filter(TEST[t]).length;
  return (
    <Page
      title="Справи"
      tools={
        <>
          <SearchBox value={q} onChange={setQ} placeholder="№ справи, назва або прізвище" label="Пошук справи" width={420} />
          {user.role !== "admin" && (
            <button type="button" className="btn1" onClick={() => setAdding(true)}>
              Нова справа
            </button>
          )}
        </>
      }
    >
      <Problem text={failed} />
      {!cases ? (
        !failed && <Loading />
      ) : (
        <div className="beside">
          <div className="beside-list case-list">
            <Strip
              value={tab}
              onChange={setTab}
              tabs={[
                { id: "", label: "Усі", n: n("") },
                { id: "mine", label: "Мої", n: n("mine") },
                { id: "wait", label: "Без тому", n: n("wait") },
              ]}
            />
            <section className="card fill" key={tab}>
              <ul className="work-rows cases">
                {shown.map((c) => (
                  <li key={c.id}>
                    <button type="button" className={c.id === open ? "on" : undefined} onClick={() => setOpen(c.id)}>
                      <b className="num">{c.number}</b>
                      <b>{c.title || "Без назви"}</b>
                      <span className="muted num">{c.count} док.</span>
                      <span className="muted">{c.responsible.name}</span>
                      {c.waiting > 0 && <span className="waiting">{c.waiting} без тому</span>}
                    </button>
                  </li>
                ))}
              </ul>
              {!shown.length && <div className="table-empty">{q ? <NothingFound q={q} onClear={() => setQ("")} /> : <b>Справ немає</b>}</div>}
            </section>
          </div>
          {card && card.id === open ? (
            <Entries
              key={card.id}
              card={card}
              user={user}
              people={people}
              onChanged={() => {
                void loadCard();
                void load();
              }}
            />
          ) : (
            <section className="card fill nothing">{open ? <Loading /> : "Справу заводять, коли долучають до неї документ, або кнопкою «Нова справа»."}</section>
          )}
        </div>
      )}
      {adding && (
        <NewCase
          user={user}
          people={people}
          onClose={() => setAdding(false)}
          onMade={(c) => {
            setAdding(false);
            setTab("");
            setQ("");
            setOpen(c.id);
            void load();
          }}
        />
      )}
    </Page>
  );
}

function Entries({ card, user, people, onChanged }: { card: CaseCard; user: User; people: PersonPick[]; onChanged: () => void }) {
  const fills = card.responsible.id === user.id || OVERSEER(user);
  const columns = useMemo<Column<CaseEntry>[]>(
    () => [
      { key: "no", label: "№", width: 140, render: (e) => <span className="docno">{docNo(e.number)}</span>, sort: (e) => e.number },
      { key: "what", label: "Стислий зміст", render: (e) => (e.summary === null ? <span className="muted">зміст бачить виконавець</span> : <b className="what">{e.summary || "—"}</b>), sort: (e) => e.summary ?? "" },
      { key: "date", label: "Дата", width: 126, render: (e) => <span className="num">{dmy(e.doc_date)}</span>, sort: (e) => e.doc_date },
      ...(fills
        ? [{ key: "vol", label: "Том", parts: ["Аркуші", "Де зараз"], width: 400, render: (e: CaseEntry) => <FilingRow entry={e} onSaved={onChanged} />, sort: (e: CaseEntry) => e.volume ?? 0 }]
        : [
            { key: "vol", label: "Том", width: 90, render: (e: CaseEntry) => e.volume ?? "—", sort: (e: CaseEntry) => e.volume ?? 0 },
            { key: "sheets", label: "Аркуші", width: 120, render: (e: CaseEntry) => e.sheets || "—" },
            { key: "loc", label: "Де зараз", width: 150, render: (e: CaseEntry) => e.location_label, sort: (e: CaseEntry) => e.location_label },
          ]),
    ],
    [fills, onChanged],
  );
  const list = useList(card.entries ?? none, columns, { key: "date", dir: -1 }, entryText);
  return (
    <div className="beside-list">
      <header className="card case-head">
        <h2 title={card.title}>
          {card.number} {card.title}
        </h2>
        {OVERSEER(user) ? <Responsible card={card} people={people} onSaved={onChanged} /> : <span className="muted">відповідає {card.responsible.name}</span>}
        <span className="spacer" />
        <SearchBox value={list.q} onChange={list.setQ} placeholder="№ або зміст" label="Пошук документа у справі" width={300} />
      </header>
      <section className="card fill">
        <ListTable tall={fills} rows={list.shown} columns={columns} rowKey={(e) => e.document_id} sort={list.sort} empty={list.q ? <NothingFound q={list.q} onClear={() => list.setQ("")} /> : <b>У справі ще немає документів</b>} />
        {list.long && list.pager}
      </section>
    </div>
  );
}

/** Where one paper is: text, and boxes only after «Змінити» (first-trial.md, rule 9). */
function FilingRow({ entry, onSaved }: { entry: CaseEntry; onSaved: () => void }) {
  const form = useForm({ volume: "", sheets: "", location: entry.location });
  const v = form.values;
  const { busy, run } = useAction();
  const { offer, say } = useUndo();
  const [editing, setEditing] = useState(false);
  const empty = !entry.volume || !entry.sheets;
  if (!editing)
    return (
      <span className="filing">
        <span className="num">{entry.volume ?? "—"}</span>
        <span className="num cut">{entry.sheets || "—"}</span>
        <span className="cut">{entry.location_label}</span>
        <button
          type="button"
          className="btn2 small"
          aria-label={`${empty ? "Вписати" : "Змінити"}, ${docNo(entry.number)}`}
          onClick={() => {
            form.reset({ volume: entry.volume ? String(entry.volume) : "", sheets: entry.sheets, location: entry.location });
            setEditing(true);
          }}
        >
          {empty ? "Вписати" : "Змінити"}
        </button>
      </span>
    );
  return (
    <form
      className="filing"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          try {
            await api.fillFiling(entry.document_id, v.volume ? Number(v.volume) : null, v.sheets, v.location);
          } catch (err) {
            say(`${docNo(entry.number)}: не збережено. ${message(err)}`);
            return; // the boxes stay open with what was typed
          }
          setEditing(false);
          offer({ text: `${docNo(entry.number)}: збережено`, doc: entry.document_id, action: "filing_changed", after: onSaved });
          onSaved();
        });
      }}
      onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setEditing(false))}
    >
      <input className="input num" inputMode="numeric" autoFocus value={v.volume} onChange={(e) => form.set("volume", e.target.value.replace(/\D/g, ""))} placeholder="1" aria-label={`Том, ${docNo(entry.number)}`} />
      <input className="input num" value={v.sheets} onChange={(e) => form.set("sheets", e.target.value.replace(/[^\d,\s–-]/g, ""))} placeholder="1-3" aria-label={`Аркуші, ${docNo(entry.number)}`} />
      <select aria-label={`Де зараз, ${docNo(entry.number)}`} value={v.location} onChange={(e) => form.set("location", e.target.value as Location)}>
        {LOCATIONS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <span className="filing-do">
        <button className="btn1 small" disabled={busy} aria-busy={busy}>
          Зберегти
        </button>
        <ClearButton label="Не змінювати" onClick={() => setEditing(false)} />
      </span>
    </form>
  );
}

const answerable = (people: PersonPick[]) => people.filter((p) => p.role !== "superchief");

function Responsible({ card, people, onSaved }: { card: CaseCard; people: PersonPick[]; onSaved: () => void }) {
  const { busy, error, run } = useAction();
  return (
    <label className="who-select">
      <span className="muted">відповідає</span>
      <select disabled={busy} value={card.responsible.id} onChange={(e) => void run(async () => (await api.setResponsible(card.id, Number(e.target.value)), onSaved()))}>
        {!answerable(people).some((p) => p.id === card.responsible.id) && <option value={card.responsible.id}>{card.responsible.name}</option>}
        {answerable(people).map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <Problem text={error} />
    </label>
  );
}

function NewCase({ user, people, onClose, onMade }: { user: User; people: PersonPick[]; onClose: () => void; onMade: (c: CaseCard) => void }) {
  const choosing = user.role === "superchief"; // he does not answer for справи himself
  const form = useForm({ number: "", title: "", who: 0 });
  const v = form.values;
  const { busy, error, run } = useAction();
  const [tried, setTried] = useState(false);
  const save = () => (v.number.trim() && (!choosing || v.who) ? void run(async () => onMade(await api.startCase(v.number, v.title, v.who || null))) : setTried(true));
  return (
    <Modal
      title="Нова справа"
      width={520}
      onClose={onClose}
      dirty={form.dirty}
      onSave={save}
      footer={
        <>
          <span className="spacer" />
          <button type="submit" form="case-form" className="btn1" disabled={busy} aria-busy={busy}>
            Створити
          </button>
        </>
      }
    >
      <form
        id="case-form"
        noValidate
        className="modal-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="№ справи" htmlFor="n-no" required error={tried && !v.number.trim() ? "Впишіть № справи" : ""}>
          <TextField id="n-no" value={v.number} onChange={(x) => form.set("number", x)} placeholder="07-15" autoFocus />
        </Field>
        <Field label="Назва" htmlFor="n-title">
          <TextField id="n-title" value={v.title} onChange={(x) => form.set("title", x)} placeholder="Листування з міністерством" />
        </Field>
        {choosing && (
          <Field label="Відповідальний" htmlFor="n-who" required error={tried && !v.who ? "Оберіть відповідального" : ""}>
            <select id="n-who" className="input sel" value={v.who} onChange={(e) => form.set("who", Number(e.target.value))}>
              <option value={0}>— оберіть —</option>
              {answerable(people).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <button type="submit" hidden />
      </form>
      <Problem text={error} />
    </Modal>
  );
}
