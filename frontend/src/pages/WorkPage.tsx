/* Документи: Огляд / Документи / Мої документи / Справи on the real API
   (docs/contracts/two-chiefs.md, prepared-and-cases.md), built from the shared parts of
   stage1-shell.md. Who may do what is decided by the server; the buttons here only hide what
   certainly would be refused. */
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, type UndoAction, type CaseCard, type CaseRow, type DictionaryItem, type Doc, type DocFields, type Location, type Person, type PersonPick, type User } from "../api";
import { DataTable, type Column } from "../components/DataTable";
import { DateField, Field, NumberField, TextField } from "../components/form";
import { useAction, useAutosave, useForm } from "../components/hooks";
import { useUndo } from "../components/Undo";
import { PeoplePicker } from "../components/PeoplePicker";
import { ClearButton, Loading, Modal, Seg, Urgent } from "../components/ui";
import { CalendarView } from "./CalendarView";
import { daysLeft, dmy, docNo, MAIN_LABEL, message, todayIso } from "../lib";

const SOON_DAYS = 5; // «Залишилось N дн.» from here on
const OVERSEER = (u: User) => u.role === "superchief" || u.role === "admin";
const deadlineOf = (d: Doc) => d.dept_deadline ?? d.super_deadline;

type Tone = { label: string; cls: string; order: number; row?: string };

/** Red only for прострочено, yellow only for «без виконавця» (stage1-shell.md, rule 1). */
function tone(d: Doc): Tone {
  if (d.state === "prepared") return { label: "Підготовлено", cls: "", order: 7, row: "done" };
  if (d.state === "closed") return { label: "Закрито", cls: "", order: 6, row: "done" };
  if (d.state === "review") return { label: "На перевірці", cls: "", order: 5 };
  if (d.state === "unassigned") return { label: "Без виконавця", cls: "wait", order: 1 };
  const left = daysLeft(deadlineOf(d));
  if (left < 0) return { label: `Прострочено на ${-left} дн.`, cls: "late", order: 0, row: "late" };
  if (left <= SOON_DAYS) return { label: `Залишилось ${left} дн.`, cls: "", order: 2 };
  return { label: "В роботі", cls: "", order: 3 };
}

function doneNote(d: Doc): string | null {
  if (!d.done_at || d.kind === "prepared") return null;
  const ahead = daysLeft(deadlineOf(d)) - daysLeft(d.done_at.slice(0, 10));
  return ahead >= 0 ? `виконано ${dmy(d.done_at)}, за ${ahead} дн. до строку` : `виконано ${dmy(d.done_at)}, із запізненням ${-ahead} дн.`;
}

const State = ({ t }: { t: Tone }) => <span className={`state ${t.cls}`}>{t.label}</span>;
const Sub = ({ children }: { children: ReactNode }) => <div className="muted" style={{ fontSize: 13 }}>{children}</div>;
const No = ({ d }: { d: Doc }) => (
  <span className="docno">
    {docNo(d.number)}
    {d.urgent && <Urgent />}
  </span>
);
/** An open urgent one goes before everything (rule 2). */
const order = (d: Doc) => (d.urgent && d.state !== "closed" ? -1 : tone(d).order);
const Cut = ({ text, empty = "—" }: { text: string; empty?: string }) =>
  text ? (
    <span className="cut" title={text}>
      {text}
    </span>
  ) : (
    <span className="muted">{empty}</span>
  );
const Summary = ({ d }: { d: Doc }) => <Cut text={d.summary} empty="стислий зміст ще не заповнено" />;
const FilingCell = ({ d }: { d: Doc }) =>
  d.filing ? (
    <span title={d.filing.volume ? `т. ${d.filing.volume}, арк. ${d.filing.sheets || "—"} · відповідальний ${d.filing.responsible.name}` : `том і аркуші ще не вписано · відповідальний ${d.filing.responsible.name}`}>
      {d.filing.case_number}
    </span>
  ) : (
    <span className="muted">—</span>
  );
/** A person in a row: a click shows only their documents (30.12). */
const Who = ({ p, onPick }: { p: Person | null; onPick?: (p: Person) => void }) =>
  !p ? (
    <span className="muted">не призначено</span>
  ) : onPick ? (
    <button
      type="button"
      className="who-link"
      title={`Показати документи: ${p.name}`}
      onClick={(e) => {
        e.stopPropagation();
        onPick({ id: p.id, name: p.name });
      }}
    >
      {p.name}
    </button>
  ) : (
    <>{p.name}</>
  );

type Lists = { items: DictionaryItem[]; people: PersonPick[]; docs: Doc[] };
const nameOf = (items: DictionaryItem[], id: number | null) => (id ? items.find((i) => i.id === id)?.name ?? "—" : null);
const docText = (d: Doc) => `${d.number} ${d.summary} ${d.executor?.name ?? ""} ${d.chief?.name ?? ""}`;

/** «main» is the role's own first page (stage2-roles.md, rule 1): Реєстрація, Розписати or Мої документи. */
export type View = "main" | "docs" | "cases" | "calendar";


export default function WorkPage({ user, view }: { user: User; view: View }) {
  const [lists, setLists] = useState<Lists | null>(null);
  const [mine, setMine] = useState<Doc[]>([]);
  const [q, setQ] = useState("");
  const [failed, setFailed] = useState("");
  const [open, setOpen] = useState<Doc | null>(null);
  const [adding, setAdding] = useState(false);
  // in the address: it stays when another page opens «Документи», on reload and on «Назад»
  const [params, setParams] = useSearchParams();
  const who = lists?.people.find((p) => p.id === Number(params.get("who"))) ?? null;
  const setWho = (p: Person | null) => setParams(p ? { who: String(p.id) } : {});
  const [fresh, setFresh] = useState<number | null>(null); // the row just registered flows in
  const [stamp, setStamp] = useState(0); // a change in a card: the calendar asks again
  const navigate = useNavigate();
  const showPerson = (p: Person) => navigate(`/dokumenty?who=${p.id}`);

  const reload = useCallback(async () => {
    try {
      const [items, people, docs, my] = await Promise.all([api.dictionaries(), api.people(), api.documents(false, q), api.documents(true)]);
      setLists({ items, people, docs });
      setStamp((n) => n + 1);
      setMine(my);
      setFailed("");
    } catch (e) {
      setFailed(message(e));
    }
  }, [q]);
  useEffect(() => {
    const t = setTimeout(reload, 250);
    return () => clearTimeout(t);
  }, [reload]);

  const main = user.role === "admin" ? "docs" : view === "main" ? user.role : view;
  const title = view === "main" ? MAIN_LABEL[user.role] : { docs: "Документи", cases: "Справи", calendar: "Календар" }[view];
  useEffect(() => {
    document.title = `${title} — Діловод`;
  }, [title]);
  const changed = async (doc?: Doc) => {
    await reload();
    if (doc) setOpen(doc);
  };
  const preparing = user.role === "chief" || user.role === "user";
  return (
    <>
      <header className="topbar">
        <div>
          <div className="eyebrow">сьогодні {dmy(todayIso())}</div>
          <h1 id="page-title" tabIndex={-1}>
            {title}
          </h1>
        </div>
        <span className="spacer" />
        {preparing && main !== "cases" && main !== "calendar" && (
          <button className="btn1" onClick={() => setAdding(true)}>
            + Підготовлений
          </button>
        )}
      </header>
      <div className="content">
        {failed && <p className="error" role="alert">{failed}</p>}
        {!lists ? (
          <Loading />
        ) : (
          <>
            {main === "superchief" && (
              <Register
                lists={lists}
                onRegistered={async (d) => {
                  setFresh(d?.id ?? null);
                  await reload();
                }}
              />
            )}
            {main === "superchief" && <DocsTable rows={lists.docs} q={q} setQ={setQ} who={who} setWho={setWho} fresh={fresh} title="Журнал" onOpen={setOpen} />}
            {main === "chief" && <Assign user={user} lists={lists} onChanged={reload} onOpen={setOpen} onPerson={showPerson} />}
            {main === "user" && <DocsTable rows={mine} title="Де я виконавець або автор" onOpen={setOpen} />}
            {main === "docs" && <DocsTable rows={lists.docs} q={q} setQ={setQ} who={who} setWho={setWho} onOpen={setOpen} />}
            {main === "cases" && <Cases user={user} people={lists.people} onChanged={reload} />}
            {main === "calendar" && <CalendarView user={user} people={lists.people} onOpen={setOpen} stamp={stamp} />}
          </>
        )}
      </div>
      {open && lists && (
        <DocDialog
          key={open.id}
          doc={open}
          user={user}
          lists={lists}
          mine={mine}
          onClose={() => {
            setOpen(null);
            reload(); // what was saved on the way out shows in the list
          }}
          onChanged={changed}
        />
      )}
      {adding && lists && (
        <AddDialog
          user={user}
          lists={lists}
          onClose={() => setAdding(false)}
          onSaved={async (doc) => {
            setAdding(false);
            await changed(doc);
          }}
        />
      )}
    </>
  );
}

/** Суперначальник: one row over the journal; Enter registers (stage2-roles.md, rules 2–3). */
function Register({ lists, onRegistered }: { lists: Lists; onRegistered: (d: Doc | null) => Promise<void> }) {
  const form = useForm({ number: "", date: todayIso(), resolution: null as number | null, to: [] as PersonPick[], deadline: "", urgent: false });
  const v = form.values;
  const { busy, error, run } = useAction();
  const { offer } = useUndo();
  const ready = v.number.trim() !== "" && v.date !== "" && v.deadline !== "" && v.to.length > 0;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    run(async () => {
      const doc = await api.register({ number: v.number, doc_date: v.date, resolution_id: v.resolution, super_deadline: v.deadline, addressee_ids: v.to.map((p) => p.id), urgent: v.urgent });
      // the date and the резолюція stay from the last one: a pile of papers is mostly alike
      form.reset({ ...v, number: "", to: [], deadline: "", urgent: false });
      document.getElementById("r-no")?.focus();
      offer({ text: `Зареєстровано ${docNo(doc.number)}`, doc: doc.id, action: "document_registered", after: () => onRegistered(null) });
      await onRegistered(doc);
    });
  };
  return (
    <section className="card register" aria-label="Новий вхідний">
      <form onSubmit={submit} className="register-row">
        <Field label="Вх. №" htmlFor="r-no">
          <TextField id="r-no" value={v.number} onChange={(x) => form.set("number", x)} placeholder="1246" autoFocus clearLabel="Очистити номер" />
        </Field>
        <DateField label="Дата" value={v.date} onChange={(x) => form.set("date", x)} />
        <Field label="Резолюція" htmlFor="r-res">
          <Choice id="r-res" items={lists.items} kind="resolution" value={v.resolution} onChange={(x) => form.set("resolution", x)} />
        </Field>
        <Field label="Розпис" htmlFor="r-to">
          <PeoplePicker id="r-to" label="Розпис" people={lists.people.filter((p) => p.role !== "superchief")} chosen={v.to} onChange={(x) => form.set("to", x)} />
        </Field>
        <DateField label="Строк" value={v.deadline} onChange={(x) => form.set("deadline", x)} min={v.date || undefined} />
        <label className="check urgent-check">
          <input type="checkbox" checked={v.urgent} onChange={(e) => form.set("urgent", e.target.checked)} />
          Терміново
        </label>
        <button className="btn1" disabled={busy || !ready} aria-busy={busy}>
          Зареєструвати ↵
        </button>
      </form>
      <Problem text={error} />
    </section>
  );
}

/** Начальник: the documents that wait for him to pick the executor (stage2-roles.md, rules 4–5). */
function Assign({ user, lists, onChanged, onOpen, onPerson }: { user: User; lists: Lists; onChanged: () => Promise<void>; onOpen: (d: Doc) => void; onPerson: (p: Person) => void }) {
  const waiting = lists.docs.filter((d) => d.kind === "incoming" && d.state === "unassigned" && d.addressees.some((a) => a.id === user.id));
  const check = lists.docs.filter((d) => d.state === "review" && d.chief?.id === user.id && d.executor?.id !== user.id);
  const people = lists.people.filter((p) => p.role === "user");
  const load = (p: Person) => lists.docs.filter((d) => d.executor?.id === p.id && d.state === "work").length;
  const [pick, setPick] = useState<{ doc: number; person: Person } | null>(null);
  return (
    <>
      {check.length > 0 && (
        <div className="assign-list">
          {check.map((d) => (
            <article key={d.id} className="assign-card check">
              <header>
                <button type="button" className="who-link docno" onClick={() => onOpen(d)}>
                  Вхідний {docNo(d.number)} від {dmy(d.doc_date)}
                </button>
                {d.urgent && <Urgent />}
                <span className="muted">
                  {d.executor?.name} виконав · {d.summary}
                </span>
                <button type="button" className="btn2 small" style={{ marginLeft: "auto" }} onClick={() => onOpen(d)}>
                  Перевірити
                </button>
              </header>
            </article>
          ))}
        </div>
      )}
      {waiting.length === 0 && check.length > 0 ? null : waiting.length === 0 ? (
        <section className="card table-empty" style={{ padding: 20 }}>
          Усе розписано. Нові документи з'являться тут, щойно суперначальник розпише їх на вас.
        </section>
      ) : (
        <div className="assign-list">
          {waiting.map((d) => (
            <article key={d.id} className="assign-card">
              <header>
                <button type="button" className="who-link docno" onClick={() => onOpen(d)}>
                  Вхідний {docNo(d.number)} від {dmy(d.doc_date)}
                </button>
                {d.urgent && <Urgent />}
                <span className="muted">
                  {nameOf(lists.items, d.resolution_id) ?? "без резолюції"} · строк {dmy(d.super_deadline)}
                </span>
              </header>
              {pick?.doc === d.id ? (
                <Confirm doc={d} person={pick.person} onCancel={() => setPick(null)} onDone={async () => (setPick(null), await onChanged())} />
              ) : (
                <div className="assign-people">
                  {people.map((p) => (
                    <button key={p.id} type="button" onClick={() => setPick({ doc: d.id, person: p })}>
                      {p.name}
                      <span className="num">{load(p)}</span>
                    </button>
                  ))}
                  <button type="button" className="self" onClick={() => setPick({ doc: d.id, person: { id: user.id, name: "сам" } })}>
                    Виконаю сам
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      <DocsTable rows={lists.docs} title="Документи відділу" onOpen={onOpen} setWho={(p) => p && onPerson(p)} />
    </>
  );
}

/** «Коваль Д. · строк 27.01.2027 · Підтвердити ↵ · Змінити» (stage2-roles.md, rule 5). */
function Confirm({ doc, person, onCancel, onDone }: { doc: Doc; person: Person; onCancel: () => void; onDone: () => Promise<void> }) {
  const [deadline, setDeadline] = useState(doc.super_deadline);
  const [changing, setChanging] = useState(false);
  const { busy, error, run } = useAction();
  const { offer } = useUndo();
  const confirm = (e?: FormEvent) => {
    e?.preventDefault();
    if (!deadline) return;
    run(async () => {
      await api.assign(doc.id, person.id, deadline === doc.super_deadline ? null : deadline);
      offer({ text: `${docNo(doc.number)} → ${person.name}`, doc: doc.id, action: "document_assigned", after: () => onDone() });
      await onDone();
    });
  };
  return (
    <form className="assign-confirm" onSubmit={confirm} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onCancel())}>
      <b>{person.name === "сам" ? "Виконаю сам" : person.name}</b>
      {changing ? (
        <DateField label="Строк відділу" value={deadline} onChange={setDeadline} max={doc.super_deadline} autoFocus />
      ) : (
        <span>
          строк <span className="num">{dmy(deadline)}</span>
        </span>
      )}
      <span className="spacer" />
      <button className="btn1" autoFocus={!changing} disabled={busy || !deadline} aria-busy={busy}>
        Підтвердити ↵
      </button>
      {!changing && (
        <button type="button" className="btn2" onClick={() => setChanging(true)}>
          Змінити
        </button>
      )}
      <button type="button" className="btn2" onClick={onCancel}>
        Інша людина
      </button>
      <Problem text={error} />
    </form>
  );
}

type Kind = "incoming" | "prepared";

function DocsTable({
  rows,
  q,
  setQ,
  who,
  setWho,
  title = "Усі документи, які я бачу",
  fresh,
  onOpen,
}: {
  rows: Doc[];
  fresh?: number | null;
  q?: string;
  setQ?: (q: string) => void;
  who?: Person | null;
  setWho?: (p: Person | null) => void;
  title?: string;
  onOpen: (d: Doc) => void;
}) {
  const [kind, setKind] = useState<Kind>("incoming");
  const ofKind = rows.filter((d) => d.kind === kind);
  const shown = who ? ofKind.filter((d) => d.executor?.id === who.id) : ofKind;
  const n = (k: Kind) => rows.filter((d) => d.kind === k && (!who || d.executor?.id === who.id)).length;
  const common: Column<Doc>[] = [
    { key: "no", label: "№", render: (d) => <No d={d} />, sort: (d) => d.number },
    { key: "date", label: "Дата", render: (d) => <span className="num">{dmy(d.doc_date)}</span>, sort: (d) => d.doc_date },
    { key: "what", label: "Стислий зміст", render: (d) => <Summary d={d} /> },
  ];
  const tail: Column<Doc>[] = [
    { key: "case", label: "Справа", render: (d) => <FilingCell d={d} />, sort: (d) => d.filing?.case_number ?? "" },
    { key: "state", label: "Стан", render: (d) => <State t={tone(d)} />, sort: order },
  ];
  const columns: Column<Doc>[] =
    kind === "incoming"
      ? [
          ...common,
          { key: "deadline", label: "Строк", render: (d) => <span className="num">{dmy(deadlineOf(d))}</span>, sort: (d) => deadlineOf(d) },
          { key: "who", label: "Виконавець", render: (d) => <Who p={d.executor} onPick={setWho ?? undefined} />, sort: (d) => d.executor?.name ?? "" },
          ...tail,
        ]
      : [
          ...common,
          { key: "who", label: "Автор", render: (d) => <Who p={d.executor} onPick={setWho ?? undefined} />, sort: (d) => d.executor?.name ?? "" },
          { key: "chief", label: "Начальник", render: (d) => d.chief?.name ?? "—", sort: (d) => d.chief?.name ?? "" },
          ...tail,
        ];
  return (
    <DataTable
      key={kind}
      title={title}
      right={
        <>
          {who && setWho && (
            <span className="filter-chip">
              {who.name}
              <ClearButton label={`Показати всіх, не лише ${who.name}`} onClick={() => setWho(null)} />
            </span>
          )}
          <Seg
            label="Які документи"
            value={kind}
            onChange={setKind}
            options={[
              { value: "incoming", label: `Вхідні ${n("incoming")}` },
              { value: "prepared", label: `Підготовлені ${n("prepared")}` },
            ]}
          />
        </>
      }
      rows={shown}
      columns={columns}
      rowKey={(d) => d.id}
      match={setQ ? undefined : docText}
      query={q}
      onQuery={setQ}
      placeholder="№ або стислий зміст"
      searchLabel="Пошук документа"
      initialSort={{ key: "state", dir: 1 }}
      onRow={onOpen}
      rowClass={(d) => [tone(d).row, d.id === fresh ? "row-in" : ""].join(" ").trim() || undefined}
      empty={who ? `У ${who.name} таких документів немає.` : "Документів поки немає."}
    />
  );
}

const grid = (children: ReactNode) => <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>{children}</div>;

function Choice({ items, kind, value, onChange, id, empty = "— не вказано —" }: { items: DictionaryItem[]; kind: string; value: number | null; onChange: (v: number | null) => void; id?: string; empty?: string }) {
  return (
    <select id={id} className="sel full input" value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">{empty}</option>
      {items
        .filter((i) => i.kind === kind)
        .map((i) => (
          <option key={i.id} value={i.id}>
            {i.name}
          </option>
        ))}
    </select>
  );
}

const Problem = ({ text }: { text: string }) =>
  text ? (
    <p className="error" role="alert" style={{ margin: 0 }}>
      {text}
    </p>
  ) : null;

/** A new підготовлений (вхідні are registered on «Реєстрація», stage2-roles.md, rule 2). */
function AddDialog({ user, lists, onClose, onSaved }: { user: User; lists: Lists; onClose: () => void; onSaved: (d: Doc) => void }) {
  const chiefs = lists.people.filter((p) => p.role === "chief");
  const form = useForm({ number: "", date: todayIso(), summary: "", grif: null as number | null, chief: (user.role === "chief" ? user.id : chiefs[0]?.id ?? null) as number | null });
  const v = form.values;
  const { busy, error, run } = useAction();
  const ready = v.number.trim() !== "" && v.date !== "";
  const save = () =>
    ready &&
    run(async () => onSaved(await api.createPrepared({ number: v.number, doc_date: v.date, chief_id: v.chief ?? 0, classification_id: v.grif, summary: v.summary, copy_number: "", sheets: null })));
  return (
    <Modal
      title="Підготовлений документ"
      width={680}
      onClose={onClose}
      dirty={form.dirty}
      onSave={save}
      footer={
        <>
          <button className="btn2" onClick={onClose}>
            Скасувати
          </button>
          <span className="spacer" />
          <button className="btn1" form="add-form" disabled={busy || !ready} aria-busy={busy}>
            Зберегти ↵
          </button>
        </>
      }
    >
      <form
        id="add-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        style={{ display: "contents" }}
      >
        {grid(
          <>
            <Field label="Номер з журналу РСВ" htmlFor="p-no">
              <TextField id="p-no" value={v.number} onChange={(x) => form.set("number", x)} placeholder="412" autoFocus clearLabel="Очистити номер" />
            </Field>
            <DateField label="Дата" value={v.date} onChange={(x) => form.set("date", x)} />
            <Field label="Стислий зміст" htmlFor="p-sum" wide>
              <TextField id="p-sum" value={v.summary} onChange={(x) => form.set("summary", x)} placeholder="Довідка щодо…" clearLabel="Очистити стислий зміст" />
            </Field>
            <Field label="Гриф" htmlFor="p-grif">
              <Choice id="p-grif" items={lists.items} kind="classification" value={v.grif} onChange={(x) => form.set("grif", x)} />
            </Field>
            {user.role === "chief" ? (
              <Field label="Начальник">
                <div>{user.name} (ви)</div>
              </Field>
            ) : (
              <Field label="Мій начальник" htmlFor="p-chief">
                <select id="p-chief" className="sel full input" value={v.chief ?? ""} onChange={(e) => form.set("chief", Number(e.target.value))}>
                  {chiefs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </>,
        )}
        {/* Enter in any box submits; the button lives in the footer */}
        <button type="submit" hidden />
      </form>
      <Problem text={error} />
    </Modal>
  );
}

/** An action from the card; with ``undo`` the toast offers «Скасувати» (stage2-roles.md, rule 9). */
type Act = (call: () => Promise<Doc | void>, undo?: { text: string; action: UndoAction }) => Promise<void>;
type Report = (part: string, dirty: boolean) => void;

/** A part of the document dialog tells the dialog whether it holds unsaved changes. */
function useReport(report: Report, part: string, dirty: boolean) {
  useEffect(() => {
    report(part, dirty);
    return () => report(part, false);
  }, [report, part, dirty]);
}

/** One document: what it says, and what this person may do with it now. */
function DocDialog({ doc, user, lists, mine, onClose, onChanged }: { doc: Doc; user: User; lists: Lists; mine: Doc[]; onClose: () => void; onChanged: (d?: Doc) => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [parts, setParts] = useState<Record<string, boolean>>({});
  const report = useCallback<Report>((part, dirty) => setParts((p) => (p[part] === dirty ? p : { ...p, [part]: dirty })), []);
  const { offer } = useUndo();
  // the executor's fields still on their way are saved before any other action
  const flush = useRef<() => Promise<boolean>>(async () => true);
  const act: Act = async (call, undo) => {
    await run(async () => {
      if (!(await flush.current())) return; // not saved, the reason is by the fields: nothing goes on with old data
      const after = await call();
      await onChanged(after ? after : undefined);
      if (undo) offer({ ...undo, doc: doc.id, after: (d) => (d ? onChanged(d) : onClose()) });
    });
  };
  const executor = doc.executor?.id === user.id;
  const inRozpys = doc.addressees.some((p) => p.id === user.id) && user.role === "chief";
  const leads = OVERSEER(user) || (inRozpys && (!doc.chief || doc.chief.id === user.id));
  const items = lists.items;
  const editable = (doc.state === "work" && executor) || (doc.kind === "prepared" && (executor || OVERSEER(user)));
  const subtitle =
    doc.kind === "prepared"
      ? `Підготовлений · автор ${doc.executor?.name} · начальник ${doc.chief?.name}`
      : `${nameOf(items, doc.resolution_id) ?? "без резолюції"} · строк ${dmy(doc.super_deadline)} · розписано ${doc.addressees.map((p) => p.name).join(", ")}`;
  return (
    <Modal
      title={`${doc.kind === "prepared" ? "Підготовлений" : "Вхідний"} ${docNo(doc.number)} від ${dmy(doc.doc_date)}`}
      subtitle={subtitle}
      width={760}
      onClose={onClose}
      dirty={Object.values(parts).some(Boolean)}
    >
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <State t={tone(doc)} />
        {doc.executor && doc.kind === "incoming" && <span>виконавець {doc.executor.name}</span>}
        {doc.chief && doc.kind === "incoming" && <span className="muted">· перевіряє {doc.chief.name}</span>}
        {doc.dept_deadline && <span className="muted">· строк відділу {dmy(doc.dept_deadline)}</span>}
        {doneNote(doc) && <span className="muted">· {doneNote(doc)}</span>}
        {doc.urgent && <Urgent />}
        {OVERSEER(user) && doc.kind === "incoming" && (
          <button type="button" className="btn2 small" style={{ marginLeft: "auto" }} disabled={busy} onClick={() => act(() => api.markUrgent(doc.id, !doc.urgent))}>
            {doc.urgent ? "Зняти «Терміново»" : "Терміново"}
          </button>
        )}
      </div>
      {doc.note && doc.state !== "closed" && (
        <p className="note" style={{ margin: 0 }}>
          <b>Зауваження:</b> {doc.note}
        </p>
      )}
      {doc.state === "unassigned" && leads && <AssignBox doc={doc} user={user} people={lists.people} busy={busy} act={act} report={report} />}
      {editable && <WorkBox doc={doc} user={user} lists={lists} mine={mine} busy={busy} act={act} report={report} flush={flush} />}
      {!editable && <ReadOnly doc={doc} items={items} prepared={[...lists.docs, ...mine].find((d) => d.id === doc.prepared_id)} />}
      {doc.state === "review" && leads && !executor && <ReviewBox doc={doc} busy={busy} act={act} report={report} />}
      {(doc.state === "work" || doc.state === "review") && leads && <ReassignBox doc={doc} user={user} people={lists.people} busy={busy} act={act} report={report} />}
      {doc.state === "closed" && leads && <ReopenBox doc={doc} busy={busy} act={act} report={report} />}
      <Problem text={error} />
    </Modal>
  );
}

function ReadOnly({ doc, items, prepared }: { doc: Doc; items: DictionaryItem[]; prepared?: Doc }) {
  return grid(
    <>
      <Field label="Стислий зміст" wide>
        <div>{doc.summary || "—"}</div>
      </Field>
      <Field label="Гриф">
        <div>{nameOf(items, doc.classification_id) ?? "—"}</div>
      </Field>
      <Field label="№ примірника / аркушів">
        <div>{`${doc.copy_number || "—"} / ${doc.sheets ?? "—"}`}</div>
      </Field>
      {doc.kind === "incoming" && (
        <Field label="Результат">
          <div>{nameOf(items, doc.result_id) ?? "—"}</div>
        </Field>
      )}
      {doc.prepared_id && (
        <Field label="Підготовлений документ">
          <div className="docno">{prepared ? `${docNo(prepared.number)} від ${dmy(prepared.doc_date)}` : "—"}</div>
        </Field>
      )}
      <Field label="Справа">
        <FilingCell d={doc} />
      </Field>
    </>,
  );
}

function AssignBox({ doc, user, people, busy, act, report }: { doc: Doc; user: User; people: PersonPick[]; busy: boolean; act: Act; report: Report }) {
  const form = useForm({ who: [] as PersonPick[], deadline: "" });
  useReport(report, "assign", form.dirty);
  const { who, deadline } = form.values;
  return (
    <section className="card" style={{ padding: 16 }}>
      <h3 style={{ marginTop: 0, marginBottom: 12 }}>Призначити виконавця</h3>
      {grid(
        <>
          <Field label="Співробітник" htmlFor="as-who" wide>
            <PeoplePicker id="as-who" label="Співробітник" people={people.filter((p) => p.role === "user")} chosen={who} onChange={(x) => form.set("who", x)} single />
          </Field>
          <DateField label={`Строк відділу (не пізніше ${dmy(doc.super_deadline)})`} value={deadline} onChange={(x) => form.set("deadline", x)} min={todayIso() < doc.super_deadline ? todayIso() : undefined} max={doc.super_deadline} />
        </>,
      )}
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button className="btn1" disabled={busy || !who.length} onClick={() => act(() => api.assign(doc.id, who[0].id, deadline || null), { text: `Призначено: ${who[0].name}`, action: "document_assigned" })}>
          Призначити
        </button>
        {user.role === "chief" && (
          <button className="btn2" disabled={busy} onClick={() => act(() => api.assign(doc.id, user.id, null), { text: "Виконуєте самі", action: "document_assigned" })}>
            Виконаю сам
          </button>
        )}
      </div>
    </section>
  );
}

function ReassignBox({ doc, user, people, busy, act, report }: { doc: Doc; user: User; people: PersonPick[]; busy: boolean; act: Act; report: Report }) {
  const form = useForm({ who: [] as PersonPick[] });
  useReport(report, "reassign", form.dirty);
  const allowed = people.filter((p) => p.role === "user" || (OVERSEER(user) && doc.addressees.some((a) => a.id === p.id && p.role === "chief")));
  return (
    <details>
      <summary>Змінити виконавця{OVERSEER(user) ? " або передати іншому начальнику з розпису" : ""}</summary>
      <div style={{ marginTop: 10 }}>
        <PeoplePicker label="Новий виконавець" people={allowed} chosen={form.values.who} onChange={(x) => form.set("who", x)} single />
        <button className="btn2" style={{ marginTop: 10 }} disabled={busy || !form.values.who.length} onClick={() => act(() => api.reassign(doc.id, form.values.who[0].id, null))}>
          Змінити
        </button>
      </div>
    </details>
  );
}

function ReviewBox({ doc, busy, act, report }: { doc: Doc; busy: boolean; act: Act; report: Report }) {
  const form = useForm({ note: "" });
  useReport(report, "review", form.dirty);
  const note = form.values.note;
  return (
    <section className="card" style={{ padding: 16 }}>
      <h3 style={{ marginTop: 0, marginBottom: 10 }}>Перевірка</h3>
      <textarea className="why" value={note} onChange={(e) => form.set("note", e.target.value)} placeholder="Зауваження, якщо повертаєте на доопрацювання" aria-label="Зауваження" />
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button className="btn1" disabled={busy} onClick={() => act(() => api.approve(doc.id), { text: `${docNo(doc.number)} закрито`, action: "document_approved" })}>
          Закрити документ
        </button>
        <button className="btn2" disabled={busy || !note.trim()} onClick={() => act(() => api.sendBack(doc.id, note), { text: "Повернуто на доопрацювання", action: "document_returned" })}>
          Повернути
        </button>
      </div>
    </section>
  );
}

function ReopenBox({ doc, busy, act, report }: { doc: Doc; busy: boolean; act: Act; report: Report }) {
  const form = useForm({ reason: "" });
  useReport(report, "reopen", form.dirty);
  const reason = form.values.reason;
  return (
    <details>
      <summary>Відкрити знову</summary>
      <textarea className="why" value={reason} onChange={(e) => form.set("reason", e.target.value)} placeholder="Чому відкриваєте" aria-label="Чому відкриваєте" style={{ marginTop: 10 }} />
      <button className="btn2" style={{ marginTop: 10 }} disabled={busy || !reason.trim()} onClick={() => act(() => api.reopen(doc.id, reason))}>
        Відкрити знову
      </button>
    </details>
  );
}

type WorkValues = ReturnType<typeof workValues>;
const fieldsOf = (x: WorkValues, prepared: boolean): DocFields => ({
  classification_id: x.grif,
  summary: x.summary,
  copy_number: x.copy,
  sheets: x.sheets.trim() ? Number(x.sheets) : null,
  ...(prepared ? {} : { result_id: x.result, prepared_id: x.link }),
});
const workValues = (doc: Doc) => ({
  summary: doc.summary,
  grif: doc.classification_id,
  copy: doc.copy_number,
  sheets: doc.sheets ? String(doc.sheets) : "",
  result: doc.result_id,
  link: doc.prepared_id,
  date: doc.doc_date,
  chief: doc.chief?.id ?? 0,
});

/** The executor's form (incoming «В роботі») or the author's (prepared). */
function WorkBox({ doc, user, lists, mine, busy, act, report, flush }: { doc: Doc; user: User; lists: Lists; mine: Doc[]; busy: boolean; act: Act; report: Report; flush: { current: () => Promise<boolean> } }) {
  const prepared = doc.kind === "prepared";
  const form = useForm(workValues(doc));
  const v = form.values;
  const { say } = useUndo();
  // no «Зберегти»: a field is saved when one leaves it (stage2-roles.md, rules 6–7)
  const save = useCallback(
    (x: WorkValues) =>
      (prepared ? api.editPrepared(doc.id, { doc_date: x.date, chief_id: x.chief, ...fieldsOf(x, prepared) }) : api.fill(doc.id, fieldsOf(x, prepared))).catch((e) => {
        say(`${docNo(doc.number)}: не збережено. ${message(e)}`); // seen even if the card is closed by now
        throw e;
      }),
    [doc.id, doc.number, prepared, say],
  );
  const auto = useAutosave(v, save);
  const { reset } = form;
  const { reset: saved } = auto;
  useEffect(() => {
    reset(workValues(doc)); // after an action the document's values are the new start
    saved(workValues(doc));
  }, [doc, reset, saved]);
  flush.current = () => auto.commit();
  useReport(report, "work", auto.unsaved);
  const pick = <K extends keyof WorkValues>(key: K, value: WorkValues[K]) => {
    form.set(key, value);
    auto.commit({ ...v, [key]: value }); // a list or a date is left the moment it is picked
  };
  const leave = () => auto.commit();
  const [newNumber, setNewNumber] = useState("");
  const myPrepared = mine.filter((d) => d.kind === "prepared" && d.executor?.id === doc.executor?.id);
  const fields = () => fieldsOf(v, prepared);
  const createLinked = async () => {
    const made = await api.createPrepared({ number: newNumber, doc_date: todayIso(), chief_id: doc.chief?.id ?? lists.people.find((p) => p.role === "chief")?.id ?? 0, classification_id: v.grif, summary: "", copy_number: "", sheets: null });
    setNewNumber("");
    return api.fill(doc.id, { ...fields(), prepared_id: made.id });
  };
  return (
    <>
      {grid(
        <>
          <Field label="Стислий зміст" htmlFor="w-sum" wide>
            <TextField id="w-sum" value={v.summary} onChange={(x) => form.set("summary", x)} onBlur={leave} placeholder="Рапорт 1 управління — зміни до штату" clearLabel="Очистити стислий зміст" />
          </Field>
          <Field label="Гриф" htmlFor="w-grif">
            <Choice id="w-grif" items={lists.items} kind="classification" value={v.grif} onChange={(x) => pick("grif", x)} />
          </Field>
          {prepared && <DateField label="Дата" value={v.date} onChange={(x) => x && pick("date", x)} />}
          <Field label="№ примірника" htmlFor="w-copy">
            <TextField id="w-copy" value={v.copy} onChange={(x) => form.set("copy", x)} onBlur={leave} placeholder="1" clearLabel="Очистити № примірника" />
          </Field>
          <Field label="Аркушів" htmlFor="w-sheets">
            <NumberField id="w-sheets" value={v.sheets} onChange={(x) => form.set("sheets", x)} onBlur={leave} placeholder="3" />
          </Field>
          {prepared && user.role !== "chief" && (
            <Field label="Начальник" htmlFor="w-chief">
              <select id="w-chief" className="sel full input" value={v.chief} onChange={(e) => pick("chief", Number(e.target.value))}>
                {lists.people
                  .filter((p) => p.role === "chief")
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </Field>
          )}
          {!prepared && (
            <Field label="Результат виконання" htmlFor="w-res" wide>
              <Choice id="w-res" items={lists.items} kind="result" value={v.result} onChange={(x) => pick("result", x)} />
            </Field>
          )}
          {!prepared && (
            <Field label="Підготовлений документ (для «Створено документ»)" htmlFor="w-link" wide>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <select id="w-link" className="sel input" style={{ flex: "1 1 260px" }} value={v.link ?? ""} onChange={(e) => pick("link", e.target.value ? Number(e.target.value) : null)}>
                  <option value="">— немає —</option>
                  {myPrepared.map((p) => (
                    <option key={p.id} value={p.id}>
                      {docNo(p.number)} від {dmy(p.doc_date)} {p.summary && `— ${p.summary}`}
                    </option>
                  ))}
                </select>
                <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                  <span className="docno">№ 13/</span>
                  <input className="input num" style={{ width: 90 }} value={newNumber} onChange={(e) => setNewNumber(e.target.value)} placeholder="412" aria-label="Номер нового підготовленого" />
                  <button type="button" className="btn2" disabled={busy || !newNumber.trim()} onClick={() => act(createLinked)}>
                    + Створити
                  </button>
                </span>
              </div>
            </Field>
          )}
        </>,
      )}
      <Problem text={auto.error} />
      <CaseBox doc={doc} busy={busy} act={act} report={report} />
      <div style={{ display: "flex", gap: 8 }}>
        {!prepared && (
          <button
            className="btn1"
            disabled={busy || !v.summary.trim()}
            title={v.summary.trim() ? undefined : "Спершу заповніть стислий зміст"}
            onClick={() =>
              act(() => api.complete(doc.id), { text: `${docNo(doc.number)} — виконано`, action: "document_completed" })
            }
          >
            Виконано
          </button>
        )}
      </div>
    </>
  );
}

/** Into a справа from the list, or a new one (whoever starts it answers for it). */
function CaseBox({ doc, busy, act, report }: { doc: Doc; busy: boolean; act: Act; report: Report }) {
  const [choices, setChoices] = useState<{ id: number; number: string; title: string }[]>([]);
  const start = { pick: doc.filing ? String(doc.filing.case_id) : "", number: "", title: "" };
  const form = useForm(start);
  const { reset } = form;
  const startKey = start.pick;
  useEffect(() => reset({ pick: startKey, number: "", title: "" }), [startKey, reset]);
  useReport(report, "case", form.dirty);
  useEffect(() => {
    api.caseChoices().then(setChoices, () => setChoices([]));
  }, [startKey]); // a case just started must be in the list
  const { pick, number, title } = form.values;
  const fresh = pick === "new";
  const ready = fresh ? number.trim() !== "" : pick !== "" && pick !== String(doc.filing?.case_id ?? "");
  return (
    <section style={{ borderTop: "1px solid var(--line)", paddingTop: 14 }}>
      <Field label="Справа" htmlFor="c-pick" hint={doc.filing && `відповідальний ${doc.filing.responsible.name}`}>
        <select id="c-pick" className="sel full input" value={pick} onChange={(e) => form.set("pick", e.target.value)}>
          <option value="">— ще не долучено —</option>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.number} {c.title}
            </option>
          ))}
          <option value="new">+ Нова справа…</option>
        </select>
      </Field>
      {fresh && (
        <div style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 8, marginTop: 8 }}>
          <TextField value={number} onChange={(x) => form.set("number", x)} placeholder="№ справи" aria-label="№ нової справи" clearLabel="Очистити № справи" />
          <TextField value={title} onChange={(x) => form.set("title", x)} placeholder="Назва" aria-label="Назва нової справи" clearLabel="Очистити назву" />
        </div>
      )}
      {ready && (
        <button type="button" className="btn2" style={{ marginTop: 8 }} disabled={busy} onClick={() => act(() => api.fileDocument(doc.id, fresh ? { number, title } : { case_id: Number(pick) }), { text: "Долучено до справи", action: "document_filed" })}>
          Долучити до справи
        </button>
      )}
    </section>
  );
}

const LOCATIONS: [Location, string][] = [
  ["in_case", "У справі"],
  ["withdrawn", "Вилучено"],
  ["transferred", "Передано"],
  ["destroyed", "Знищено"],
];

function Cases({ user, people, onChanged }: { user: User; people: PersonPick[]; onChanged: () => Promise<void> }) {
  const [cases, setCases] = useState<CaseRow[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [card, setCard] = useState<CaseCard | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const found = await api.cases();
      setCases(found);
      setOpen((o) => o ?? found[0]?.id ?? null);
    } catch (e) {
      setError(message(e));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (open) api.caseCard(open).then(setCard, (e) => setError(message(e)));
  }, [open]);
  if (!cases) return error ? <Problem text={error} /> : <Loading />;
  const mineWaiting = cases.filter((c) => c.responsible.id === user.id && c.waiting > 0);
  const responsible = !!card && (card.responsible.id === user.id || OVERSEER(user));
  const entryCols: Column<CaseCard["entries"][number]>[] = [
    {
      key: "no",
      label: "Документ",
      render: (e) => (
        <>
          <span className="docno">{docNo(e.number)}</span>
          <Sub>{dmy(e.doc_date)}</Sub>
        </>
      ),
      sort: (e) => e.number,
    },
    { key: "vol", label: "Том", render: (e) => e.volume ?? "—", sort: (e) => e.volume ?? 0 },
    { key: "sheets", label: "Аркуші", render: (e) => e.sheets || "—" },
    { key: "loc", label: "Де зараз", render: (e) => e.location_label, sort: (e) => e.location_label },
  ];
  return (
    <>
      {mineWaiting.length > 0 && (
        <p className="note" style={{ margin: 0 }}>
          У ваших справах ({mineWaiting.map((c) => c.number).join(", ")}) чекають тому й аркушів:{" "}
          <b className="num" style={{ color: "var(--accent)" }}>
            {mineWaiting.reduce((n, c) => n + c.waiting, 0)}
          </b>
          .
        </p>
      )}
      <DataTable
        title={OVERSEER(user) ? "Усі справи" : user.role === "chief" ? "Мої справи і справи моїх підлеглих" : "Мої справи"}
        rows={cases}
        rowKey={(c) => c.id}
        match={(c) => `${c.number} ${c.title} ${c.responsible.name}`}
        placeholder="№, назва або відповідальний"
        searchLabel="Пошук справи"
        initialSort={{ key: "waiting", dir: -1 }}
        onRow={(c) => setOpen(c.id)}
        rowClass={(c) => (c.id === open ? "picked" : undefined)}
        empty="Справ поки немає. Справу заводять, коли долучають до неї документ."
        columns={[
          { key: "no", label: "№ справи", render: (c) => <b>{c.number}</b>, sort: (c) => c.number },
          { key: "title", label: "Назва", render: (c) => c.title || <span className="muted">—</span>, sort: (c) => c.title },
          { key: "resp", label: "Відповідальний", render: (c) => c.responsible.name, sort: (c) => c.responsible.name },
          { key: "waiting", label: "Чекають тому й аркушів", render: (c) => (c.waiting ? <b style={{ color: "var(--accent)" }}>{c.waiting}</b> : "—"), sort: (c) => c.waiting },
        ]}
      />
      {card && card.id === open && (
        <DataTable
          title={`Справа ${card.number}${card.title ? ` «${card.title}»` : ""}: документи`}
          right={OVERSEER(user) && <ResponsiblePicker card={card} people={people} onSaved={(c) => (setCard(c), load())} />}
          rows={card.entries}
          rowKey={(e) => e.document_id}
          match={(e) => e.number}
          placeholder="№ документа"
          searchLabel="Пошук документа у справі"
          initialSort={{ key: "vol", dir: 1 }}
          empty="У справі ще немає документів."
          columns={
            responsible
              ? [
                  entryCols[0],
                  {
                    key: "edit",
                    label: "Том · аркуші · де зараз",
                    render: (e) => (
                      <FilingRow
                        entry={e}
                        onSaved={async () => {
                          setCard(await api.caseCard(card.id));
                          await Promise.all([load(), onChanged()]);
                        }}
                      />
                    ),
                  },
                ]
              : entryCols
          }
        />
      )}
      <Problem text={error} />
    </>
  );
}

/** One filing in a row: Enter saves it (the responsible's main job — one key, no dialog). */
function FilingRow({ entry, onSaved }: { entry: CaseCard["entries"][number]; onSaved: () => Promise<void> }) {
  const start = { volume: entry.volume ? String(entry.volume) : "", sheets: entry.sheets, location: entry.location };
  const form = useForm(start);
  const { reset } = form;
  const startKey = JSON.stringify(start);
  useEffect(() => reset(JSON.parse(startKey)), [startKey, reset]);
  const { busy, error, run } = useAction();
  const { offer } = useUndo();
  const v = form.values;
  const save = () =>
    form.dirty &&
    run(async () => {
      await api.fillFiling(entry.document_id, v.volume ? Number(v.volume) : null, v.sheets, v.location);
      offer({ text: `Том і аркуші ${docNo(entry.number)} збережено`, doc: entry.document_id, action: "filing_changed", after: () => onSaved() });
      await onSaved();
    });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onClick={(e) => e.stopPropagation()}
      style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}
    >
      <NumberField style={{ width: 70 }} value={v.volume} onChange={(x) => form.set("volume", x)} placeholder="том" aria-label={`Том, № ${entry.number}`} />
      <input className="input num" style={{ width: 110 }} value={v.sheets} onChange={(e) => form.set("sheets", e.target.value)} placeholder="14–15" aria-label={`Аркуші, № ${entry.number}`} />
      <select className="sel input" style={{ width: 150 }} value={v.location} onChange={(e) => form.set("location", e.target.value as Location)} aria-label={`Де зараз, № ${entry.number}`}>
        {LOCATIONS.map(([val, l]) => (
          <option key={val} value={val}>
            {l}
          </option>
        ))}
      </select>
      <button className="btn1 small" disabled={!form.dirty || busy} aria-busy={busy}>
        Зберегти ↵
      </button>
      {error && <span className="field-error">{error}</span>}
    </form>
  );
}

function ResponsiblePicker({ card, people, onSaved }: { card: CaseCard; people: PersonPick[]; onSaved: (c: CaseCard) => void }) {
  const { busy, error, run } = useAction();
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <label htmlFor="resp" className="muted">
        Відповідальний
      </label>
      {error && <span className="field-error">{error}</span>}
      <select
        id="resp"
        className="sel"
        disabled={busy}
        value={card.responsible.id}
        onChange={(e) => {
          const id = Number(e.target.value);
          run(async () => onSaved(await api.setResponsible(card.id, id)));
        }}
      >
        {people
          .filter((p) => p.role !== "superchief")
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
      </select>
    </span>
  );
}
