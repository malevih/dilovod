/* Документи: Огляд / Документи / Мої документи / Справи on the real API
   (docs/contracts/two-chiefs.md, prepared-and-cases.md), built from the shared parts of
   stage1-shell.md. Who may do what is decided by the server; the buttons here only hide what
   certainly would be refused. */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api, type CaseCard, type CaseRow, type DictionaryItem, type Doc, type DocFields, type Location, type Person, type PersonPick, type User } from "../api";
import { DataTable, type Column } from "../components/DataTable";
import { DateField, Field, NumberField, TextField } from "../components/form";
import { useAction, useForm } from "../components/hooks";
import { PeoplePicker } from "../components/PeoplePicker";
import { ClearButton, Loading, Modal, Seg } from "../components/ui";
import { daysLeft, dmy, docNo, message, todayIso } from "../lib";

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
const No = ({ d }: { d: Doc }) => <span className="docno">{docNo(d.number)}</span>;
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

type View = "overview" | "docs" | "mine" | "cases";

export default function WorkPage({ user }: { user: User }) {
  const [view, setView] = useState<View>("overview");
  const [lists, setLists] = useState<Lists | null>(null);
  const [mine, setMine] = useState<Doc[]>([]);
  const [q, setQ] = useState("");
  const [failed, setFailed] = useState("");
  const [open, setOpen] = useState<Doc | null>(null);
  const [adding, setAdding] = useState(false);
  const [who, setWho] = useState<Person | null>(null);
  const showPerson = (p: Person) => {
    setWho(p);
    setView("docs");
  };

  const reload = useCallback(async () => {
    try {
      const [items, people, docs, my] = await Promise.all([api.dictionaries(), api.people(), api.documents(false, q), api.documents(true)]);
      setLists({ items, people, docs });
      setMine(my);
      setFailed("");
    } catch (e) {
      setFailed(message(e));
    }
  }, [q]);
  useEffect(() => {
    document.title = "Документи — Діловод";
  }, []);
  useEffect(() => {
    const t = setTimeout(reload, 250);
    return () => clearTimeout(t);
  }, [reload]);

  const working = mine.filter((d) => d.state === "work").length;
  const tabs: [View, string][] = [
    ["overview", "Огляд"],
    ["docs", "Документи"],
    ["mine", `Мої документи${working ? ` (${working})` : ""}`],
    ["cases", "Справи"],
  ];
  const changed = async (doc?: Doc) => {
    await reload();
    if (doc) setOpen(doc);
  };
  return (
    <>
      <header className="topbar">
        <div>
          <div className="eyebrow">сьогодні {dmy(todayIso())}</div>
          <h1 id="page-title" tabIndex={-1}>
            {tabs.find(([id]) => id === view)?.[1]}
          </h1>
        </div>
        <span className="spacer" />
        {user.role !== "admin" && (
          <button className="btn1" onClick={() => setAdding(true)}>
            {OVERSEER(user) ? "+ Зареєструвати вхідний" : "+ Підготовлений"}
          </button>
        )}
      </header>
      <nav className="tabs" aria-label="Розділ" style={{ padding: "0 32px" }}>
        {tabs.map(([id, label]) => (
          <a key={id} href="#" className={view === id ? "active" : ""} aria-current={view === id ? "page" : undefined} onClick={(e) => (e.preventDefault(), setView(id))}>
            {label}
          </a>
        ))}
      </nav>
      <div className="content">
        {failed && <p className="error" role="alert">{failed}</p>}
        {!lists ? (
          <Loading />
        ) : (
          <>
            {view === "overview" && <Overview user={user} rows={lists.docs} mine={mine} onOpen={setOpen} onPerson={showPerson} />}
            {view === "docs" && <DocsTable rows={lists.docs} q={q} setQ={setQ} who={who} setWho={setWho} onOpen={setOpen} />}
            {view === "mine" && <DocsTable rows={mine} title="Де я виконавець або автор" onOpen={setOpen} />}
            {view === "cases" && <Cases user={user} people={lists.people} onChanged={reload} />}
          </>
        )}
      </div>
      {open && lists && <DocDialog key={open.id} doc={open} user={user} lists={lists} mine={mine} onClose={() => setOpen(null)} onChanged={changed} />}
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

function Overview({ user, rows, mine, onOpen, onPerson }: { user: User; rows: Doc[]; mine: Doc[]; onOpen: (d: Doc) => void; onPerson: (p: Person) => void }) {
  const employee = user.role === "user";
  const base = (employee ? mine : rows).filter((d) => d.kind === "incoming");
  const count = (order: number) => base.filter((d) => tone(d).order === order).length;
  // colour only where it means something: the blue on what waits for this person
  const tiles: [string, number, string][] = employee
    ? [
        ["В роботі", base.filter((d) => d.state === "work").length, "var(--accent)"],
        ["Строк спливає", count(2), "var(--ink)"],
        ["Прострочено", count(0), "var(--late)"],
        ["Без стислого змісту", base.filter((d) => d.state === "work" && !d.summary).length, "var(--ink)"],
      ]
    : [
        ["Без виконавця", count(1), "var(--wait-ink)"],
        ["В роботі", count(3), "var(--ink)"],
        ["Строк спливає", count(2), "var(--ink)"],
        ["Прострочено", count(0), "var(--late)"],
        ["На перевірці", count(5), "var(--accent)"],
      ];
  const urgent = base.filter((d) => tone(d).order <= 2 || (!employee && d.state === "review"));
  const people = employee ? [] : [...new Map(base.flatMap((d) => (d.executor ? [[d.executor.id, d.executor] as const] : []))).values()];
  const per = (p: Person, o: number) => base.filter((d) => d.executor?.id === p.id && tone(d).order === o).length;
  const urgentCols: Column<Doc>[] = [
    { key: "no", label: "№", render: (d) => <No d={d} />, sort: (d) => d.number },
    { key: "date", label: "Дата", render: (d) => <span className="num">{dmy(d.doc_date)}</span>, sort: (d) => d.doc_date },
    { key: "what", label: "Стислий зміст", render: (d) => <Summary d={d} /> },
    { key: "deadline", label: "Строк", render: (d) => <span className="num">{dmy(deadlineOf(d))}</span>, sort: (d) => deadlineOf(d) },
    ...(employee ? [] : [{ key: "who", label: "Виконавець", render: (d: Doc) => <Who p={d.executor} onPick={onPerson} />, sort: (d: Doc) => d.executor?.name ?? "" }]),
    { key: "state", label: "Стан", render: (d) => <State t={tone(d)} />, sort: (d) => tone(d).order },
  ];
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))`, gap: 14 }}>
        {tiles.map(([label, n, color]) => (
          <div key={label} className="kpi">
            <span className="muted">{label}</span>
            <b className="num" style={{ fontSize: 30, fontFamily: "var(--mono)", color: n ? color : "var(--ink-3)" }}>
              {n}
            </b>
          </div>
        ))}
      </div>
      <DataTable
        title={employee ? "Що треба зробити першим" : "Потребує уваги"}
        rows={urgent}
        columns={urgentCols}
        rowKey={(d) => d.id}
        match={docText}
        placeholder="№ або стислий зміст"
        searchLabel="Пошук серед термінових"
        initialSort={{ key: "state", dir: 1 }}
        onRow={onOpen}
        rowClass={(d) => tone(d).row}
        empty="Нічого термінового."
      />
      {people.length > 0 && (
        <DataTable
          title="По людях"
          rows={people}
          rowKey={(p) => p.id}
          match={(p) => p.name}
          placeholder="Прізвище"
          searchLabel="Пошук людини"
          initialSort={{ key: "late", dir: -1 }}
          onRow={onPerson}
          rowClass={(p) => (per(p, 0) ? "late" : undefined)}
          empty="—"
          columns={[
            { key: "who", label: "Виконавець", render: (p) => <b>{p.name}</b>, sort: (p) => p.name },
            { key: "work", label: "У роботі", render: (p) => per(p, 3), sort: (p) => per(p, 3) },
            { key: "soon", label: "Строк спливає", render: (p) => per(p, 2), sort: (p) => per(p, 2) },
            { key: "late", label: "Прострочено", render: (p) => per(p, 0), sort: (p) => per(p, 0) },
            { key: "review", label: "На перевірці", render: (p) => per(p, 5), sort: (p) => per(p, 5) },
          ]}
        />
      )}
    </>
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
  onOpen,
}: {
  rows: Doc[];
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
    { key: "state", label: "Стан", render: (d) => <State t={tone(d)} />, sort: (d) => tone(d).order },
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
      rowClass={(d) => tone(d).row}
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

function AddDialog({ user, lists, onClose, onSaved }: { user: User; lists: Lists; onClose: () => void; onSaved: (d: Doc) => void }) {
  const incoming = OVERSEER(user); // the суперначальник registers, the others prepare
  const chiefs = lists.people.filter((p) => p.role === "chief");
  const form = useForm({
    number: "",
    date: todayIso(),
    resolution: null as number | null,
    to: [] as PersonPick[],
    deadline: "",
    summary: "",
    grif: null as number | null,
    chief: (user.role === "chief" ? user.id : chiefs[0]?.id ?? null) as number | null,
  });
  const v = form.values;
  const { busy, error, run } = useAction();
  const ready = v.number.trim() !== "" && v.date !== "" && (!incoming || (v.deadline !== "" && v.to.length > 0));
  const save = () =>
    ready &&
    run(async () => {
      const doc = incoming
        ? await api.register({ number: v.number, doc_date: v.date, resolution_id: v.resolution, super_deadline: v.deadline, addressee_ids: v.to.map((p) => p.id) })
        : await api.createPrepared({ number: v.number, doc_date: v.date, chief_id: v.chief ?? 0, classification_id: v.grif, summary: v.summary, copy_number: "", sheets: null });
      onSaved(doc);
    });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save();
  };
  return (
    <Modal
      title={incoming ? "Зареєструвати вхідний" : "Підготовлений документ"}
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
            {incoming ? "Зареєструвати й розписати ↵" : "Зберегти ↵"}
          </button>
        </>
      }
    >
      <form id="add-form" onSubmit={submit} style={{ display: "contents" }}>
        {incoming ? (
          <>
            {grid(
              <>
                <Field label="Вх. №" htmlFor="a-no">
                  <TextField id="a-no" value={v.number} onChange={(x) => form.set("number", x)} placeholder="1246" autoFocus clearLabel="Очистити номер" />
                </Field>
                <DateField label="Дата" value={v.date} onChange={(x) => form.set("date", x)} />
                <Field label="Резолюція" htmlFor="a-res" wide>
                  <Choice id="a-res" items={lists.items} kind="resolution" value={v.resolution} onChange={(x) => form.set("resolution", x)} />
                </Field>
                <Field label="На кого" htmlFor="a-to" wide>
                  <PeoplePicker id="a-to" label="На кого" people={lists.people.filter((p) => p.role !== "superchief")} chosen={v.to} onChange={(x) => form.set("to", x)} />
                </Field>
                <DateField label="Строк" value={v.deadline} onChange={(x) => form.set("deadline", x)} min={v.date || undefined} />
              </>,
            )}
          </>
        ) : (
          grid(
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
          )
        )}
        {/* Enter in any box submits; the button lives in the footer */}
        <button type="submit" hidden />
      </form>
      <Problem text={error} />
    </Modal>
  );
}

type Act = (call: () => Promise<Doc | void>, keepOpen?: boolean) => Promise<void>;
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
  const act: Act = async (call, keepOpen = true) => {
    await run(async () => {
      const after = await call();
      await onChanged(keepOpen && after ? after : undefined);
      if (!keepOpen) onClose();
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
      </div>
      {doc.note && doc.state !== "closed" && (
        <p className="note" style={{ margin: 0 }}>
          <b>Зауваження:</b> {doc.note}
        </p>
      )}
      {doc.state === "unassigned" && leads && <AssignBox doc={doc} user={user} people={lists.people} busy={busy} act={act} report={report} />}
      {editable && <WorkBox doc={doc} user={user} lists={lists} mine={mine} busy={busy} act={act} report={report} />}
      {doc.state !== "work" && !editable && <ReadOnly doc={doc} items={items} prepared={[...lists.docs, ...mine].find((d) => d.id === doc.prepared_id)} />}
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
        <button className="btn1" disabled={busy || !who.length} onClick={() => act(() => api.assign(doc.id, who[0].id, deadline || null))}>
          Призначити
        </button>
        {user.role === "chief" && (
          <button className="btn2" disabled={busy} onClick={() => act(() => api.assign(doc.id, user.id, null))}>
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
        <button className="btn1" disabled={busy} onClick={() => act(() => api.approve(doc.id))}>
          Закрити документ
        </button>
        <button className="btn2" disabled={busy || !note.trim()} onClick={() => act(() => api.sendBack(doc.id, note))}>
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
function WorkBox({ doc, user, lists, mine, busy, act, report }: { doc: Doc; user: User; lists: Lists; mine: Doc[]; busy: boolean; act: Act; report: Report }) {
  const prepared = doc.kind === "prepared";
  const form = useForm(workValues(doc));
  const { reset } = form;
  useEffect(() => reset(workValues(doc)), [doc, reset]); // after a save the saved values are the new start
  useReport(report, "work", form.dirty);
  const v = form.values;
  const [newNumber, setNewNumber] = useState("");
  const myPrepared = mine.filter((d) => d.kind === "prepared" && d.executor?.id === doc.executor?.id);
  const fields = (): DocFields => ({
    classification_id: v.grif,
    summary: v.summary,
    copy_number: v.copy,
    sheets: v.sheets.trim() ? Number(v.sheets) : null,
    ...(prepared ? {} : { result_id: v.result, prepared_id: v.link }),
  });
  const save = () => (prepared ? api.editPrepared(doc.id, { doc_date: v.date, chief_id: v.chief, ...fields() }) : api.fill(doc.id, fields()));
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
            <TextField id="w-sum" value={v.summary} onChange={(x) => form.set("summary", x)} placeholder="Рапорт 1 управління — зміни до штату" clearLabel="Очистити стислий зміст" />
          </Field>
          <Field label="Гриф" htmlFor="w-grif">
            <Choice id="w-grif" items={lists.items} kind="classification" value={v.grif} onChange={(x) => form.set("grif", x)} />
          </Field>
          {prepared && <DateField label="Дата" value={v.date} onChange={(x) => form.set("date", x)} />}
          <Field label="№ примірника" htmlFor="w-copy">
            <TextField id="w-copy" value={v.copy} onChange={(x) => form.set("copy", x)} placeholder="1" clearLabel="Очистити № примірника" />
          </Field>
          <Field label="Аркушів" htmlFor="w-sheets">
            <NumberField id="w-sheets" value={v.sheets} onChange={(x) => form.set("sheets", x)} placeholder="3" />
          </Field>
          {prepared && user.role !== "chief" && (
            <Field label="Начальник" htmlFor="w-chief">
              <select id="w-chief" className="sel full input" value={v.chief} onChange={(e) => form.set("chief", Number(e.target.value))}>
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
              <Choice id="w-res" items={lists.items} kind="result" value={v.result} onChange={(x) => form.set("result", x)} />
            </Field>
          )}
          {!prepared && (
            <Field label="Підготовлений документ (для «Створено документ»)" htmlFor="w-link" wide>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <select id="w-link" className="sel input" style={{ flex: "1 1 260px" }} value={v.link ?? ""} onChange={(e) => form.set("link", e.target.value ? Number(e.target.value) : null)}>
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
      <CaseBox doc={doc} busy={busy} act={act} report={report} />
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn2" disabled={busy || !form.dirty} onClick={() => act(save)}>
          Зберегти
        </button>
        {!prepared && (
          <button
            className="btn1"
            disabled={busy || !v.summary.trim()}
            title={v.summary.trim() ? undefined : "Спершу заповніть стислий зміст"}
            onClick={() =>
              act(async () => {
                await api.fill(doc.id, fields());
                return api.complete(doc.id);
              })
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
        <button type="button" className="btn2" style={{ marginTop: 8 }} disabled={busy} onClick={() => act(() => api.fileDocument(doc.id, fresh ? { number, title } : { case_id: Number(pick) }))}>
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
  const v = form.values;
  const save = () => form.dirty && run(async () => {
    await api.fillFiling(entry.document_id, v.volume ? Number(v.volume) : null, v.sheets, v.location);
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
