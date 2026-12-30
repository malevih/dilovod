/* Документи: Огляд / Документи / Мої документи / Справи on the real API
   (docs/contracts/two-chiefs.md, prepared-and-cases.md). Who may do what is decided by the
   server; the buttons here only hide what certainly would be refused. */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  api,
  ApiError,
  type CaseCard,
  type CaseRow,
  type DictionaryItem,
  type Doc,
  type DocFields,
  type Location,
  type PersonPick,
  type User,
} from "../api";
import { compare, Loading, Modal, SearchBox, SortHeader, useSort } from "../components/ui";

const RED_DAYS = 5; // «Залишилось N дн.» from here on
const muted = { color: "var(--muted)", fontSize: 13 } as const;
const OVERSEER = (u: User) => u.role === "superchief" || u.role === "admin";

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const days = (iso: string) => Math.round((Date.parse(iso) - Date.parse(todayIso())) / 86_400_000);
const dmy = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join(".") : "—");
const deadlineOf = (d: Doc) => d.dept_deadline ?? d.super_deadline;

type Tone = { label: string; fg: string; bg: string; order: number; row?: string };

/** The colour comes from what is already there (docs/domain.md, «Строки і кольори»). */
function tone(d: Doc): Tone {
  if (d.state === "prepared") return { label: "Підготовлено", fg: "#475467", bg: "var(--none-bg)", order: 7 };
  if (d.state === "closed") return { label: "Закрито", fg: "#475467", bg: "var(--none-bg)", order: 6 };
  if (d.state === "review") return { label: "На перевірці", fg: "var(--man)", bg: "var(--man-bg)", order: 5 };
  if (d.state === "unassigned") return { label: "Без виконавця", fg: "var(--warn)", bg: "var(--warn-bg)", order: 1 };
  const left = days(deadlineOf(d));
  if (left < 0) return { label: `Прострочено на ${-left} дн.`, fg: "#fff", bg: "var(--err)", order: 0, row: "#fde8e7" };
  if (left <= RED_DAYS) return { label: `Залишилось ${left} дн.`, fg: "var(--err)", bg: "var(--err-bg)", order: 2 };
  return { label: "В роботі", fg: "var(--blue)", bg: "var(--blue-bg)", order: 3 };
}

function doneNote(d: Doc): string | null {
  if (!d.done_at || d.kind === "prepared") return null;
  const ahead = days(deadlineOf(d)) - days(d.done_at.slice(0, 10));
  return ahead >= 0 ? `виконано ${dmy(d.done_at)}, за ${ahead} дн. до строку` : `виконано ${dmy(d.done_at)}, із запізненням ${-ahead} дн.`;
}

const Pill = ({ t }: { t: Tone }) => (
  <span className="pill" style={{ color: t.fg, background: t.bg, whiteSpace: "nowrap" }}>
    {t.label}
  </span>
);
const NoDate = ({ d }: { d: Doc }) => (
  <>
    <b>{d.number}</b>
    <div style={muted}>
      {dmy(d.doc_date)}
      {d.kind === "prepared" && " · підготовлений"}
    </div>
  </>
);
const Summary = ({ d }: { d: Doc }) =>
  d.summary ? <>{d.summary}</> : <span style={{ ...muted, fontStyle: "italic" }}>стислий зміст ще не заповнено</span>;
const FilingCell = ({ d }: { d: Doc }) =>
  d.filing ? (
    <span title={`Відповідальний за справу: ${d.filing.responsible.name}`}>
      {d.filing.case_number}
      <div style={muted}>{d.filing.volume ? `т. ${d.filing.volume}, арк. ${d.filing.sheets || "—"}` : "том і аркуші — ще ні"}</div>
    </span>
  ) : (
    <span style={muted}>—</span>
  );

type Lists = { items: DictionaryItem[]; people: PersonPick[]; docs: Doc[] };
const nameOf = (items: DictionaryItem[], id: number | null) => (id ? items.find((i) => i.id === id)?.name ?? "—" : null);

type View = "overview" | "docs" | "mine" | "cases";

export default function WorkPage({ user }: { user: User }) {
  const [view, setView] = useState<View>("overview");
  const [lists, setLists] = useState<Lists | null>(null);
  const [mine, setMine] = useState<Doc[]>([]);
  const [q, setQ] = useState("");
  const [failed, setFailed] = useState("");
  const [open, setOpen] = useState<Doc | null>(null);
  const [adding, setAdding] = useState(false);

  const reload = useCallback(async () => {
    try {
      const [items, people, docs, my] = await Promise.all([api.dictionaries(), api.people(), api.documents(false, q), api.documents(true)]);
      setLists({ items, people, docs });
      setMine(my);
      setFailed("");
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    }
  }, [q]);
  useEffect(() => {
    document.title = "Документи — dilovod";
  }, []);
  useEffect(() => {
    const t = setTimeout(reload, 250);
    return () => clearTimeout(t);
  }, [reload]);

  const tabs: [View, string][] = [
    ["overview", "Огляд"],
    ["docs", "Документи"],
    ["mine", `Мої документи${mine.filter((d) => d.state === "work").length ? ` (${mine.filter((d) => d.state === "work").length})` : ""}`],
    ["cases", "Справи"],
  ];
  const known = useMemo(() => new Map([...(lists?.docs ?? []), ...mine].map((d) => [d.id, d.number])), [lists, mine]);
  const changed = async (doc?: Doc) => {
    await reload();
    if (doc) setOpen(doc);
  };
  return (
    <>
      <header className="topbar with-tabs">
        <div>
          <div className="eyebrow">
            {user.name} · {user.role_label} · сьогодні {dmy(todayIso())}
          </div>
          <h1 id="page-title" tabIndex={-1}>
            {tabs.find(([id]) => id === view)?.[1]}
          </h1>
        </div>
        <span className="spacer" />
        {user.role !== "admin" && (
          <button className="btn1" onClick={() => setAdding(true)}>
            + Додати
          </button>
        )}
        <nav className="tabs" aria-label="Розділ">
          {tabs.map(([id, label]) => (
            <a key={id} href="#" className={view === id ? "active" : ""} onClick={(e) => (e.preventDefault(), setView(id))}>
              {label}
            </a>
          ))}
        </nav>
      </header>
      <div className="content">
        {failed && <p className="error" role="alert">{failed}</p>}
        {!lists ? (
          <Loading />
        ) : (
          <>
            {view === "overview" && <Overview user={user} rows={lists.docs} mine={mine} items={lists.items} onOpen={setOpen} />}
            {view === "docs" && <DocsTable rows={lists.docs} items={lists.items} known={known} q={q} setQ={setQ} onOpen={setOpen} />}
            {view === "mine" && <DocsTable rows={mine} items={lists.items} known={known} title="Де я виконавець або автор" onOpen={setOpen} />}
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

function Overview({ user, rows, mine, items, onOpen }: { user: User; rows: Doc[]; mine: Doc[]; items: DictionaryItem[]; onOpen: (d: Doc) => void }) {
  const employee = user.role === "user";
  const base = (employee ? mine : rows).filter((d) => d.kind === "incoming");
  const count = (order: number) => base.filter((d) => tone(d).order === order).length;
  const tiles: [string, number, string][] = employee
    ? [
        ["В роботі", base.filter((d) => d.state === "work").length, "var(--blue)"],
        ["Строк спливає", count(2), "var(--err)"],
        ["Прострочено", count(0), "var(--err)"],
        ["Без стислого змісту", base.filter((d) => d.state === "work" && !d.summary).length, "var(--warn)"],
      ]
    : [
        ["Без виконавця", count(1), "var(--warn)"],
        ["В роботі", count(3), "var(--blue)"],
        ["Строк спливає", count(2), "var(--err)"],
        ["Прострочено", count(0), "var(--err)"],
        ["На перевірці", count(5), "var(--man)"],
      ];
  const urgent = base.filter((d) => tone(d).order <= 2 || (!employee && d.state === "review")).sort((a, b) => tone(a).order - tone(b).order);
  const people = employee ? [] : Array.from(new Set(base.map((d) => d.executor?.name).filter((x): x is string => !!x)));
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))`, gap: 14 }}>
        {tiles.map(([label, n, color]) => (
          <div key={label} className="kpi">
            <span style={muted}>{label}</span>
            <b style={{ fontSize: 30, color: n ? color : "var(--ink)" }}>{n}</b>
          </div>
        ))}
      </div>
      <Card title={employee ? "Що треба зробити першим" : "Потребує уваги"}>
        {urgent.length === 0 ? (
          <p style={{ ...muted, padding: "0 20px 16px" }}>Нічого термінового.</p>
        ) : (
          <table className="tbl">
            <tbody>
              {urgent.map((d) => (
                <tr key={d.id} style={{ background: tone(d).row, cursor: "pointer" }} onClick={() => onOpen(d)}>
                  <td style={{ width: 110 }}>
                    <NoDate d={d} />
                  </td>
                  <td>
                    <Summary d={d} />
                    <div style={muted}>
                      {nameOf(items, d.resolution_id) ?? "без резолюції"} · строк {dmy(deadlineOf(d))}
                    </div>
                  </td>
                  {!employee && <td>{d.executor?.name ?? <span style={muted}>виконавця не призначено</span>}</td>}
                  <td style={{ textAlign: "right" }}>
                    <Pill t={tone(d)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {people.length > 0 && (
        <Card title="По людях">
          <table className="tbl">
            <thead>
              <tr>
                <th>Виконавець</th>
                <th>У роботі</th>
                <th>Строк спливає</th>
                <th>Прострочено</th>
                <th>На перевірці</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => {
                const theirs = base.filter((d) => d.executor?.name === p);
                const n = (o: number) => theirs.filter((d) => tone(d).order === o).length;
                return (
                  <tr key={p} style={{ background: n(0) ? "#fde8e7" : undefined }}>
                    <td>
                      <b>{p}</b>
                    </td>
                    <td>{n(3)}</td>
                    <td>{n(2)}</td>
                    <td>{n(0)}</td>
                    <td>{n(5)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}

function Card({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="card" style={{ overflow: "hidden" }}>
      <div className="card-head">
        <h2>{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

type Key = "no" | "deadline" | "state";

function DocsTable({
  rows: all,
  items,
  known,
  q,
  setQ,
  title = "Усі документи, які я бачу",
  onOpen,
}: {
  rows: Doc[];
  items: DictionaryItem[];
  known: Map<number, string>; // document numbers by id, for the link to a prepared one
  q?: string;
  setQ?: (q: string) => void;
  title?: string;
  onOpen: (d: Doc) => void;
}) {
  const sort = useSort<Key>("state", 1);
  const rows = useMemo(() => {
    const key: Record<Key, (d: Doc) => string | number> = { no: (d) => d.number, deadline: (d) => deadlineOf(d), state: (d) => tone(d).order };
    return [...all].sort((a, b) => compare(key[sort.key](a), key[sort.key](b)) * sort.dir);
  }, [all, sort.key, sort.dir]);
  return (
    <Card title={title} right={setQ && <SearchBox value={q ?? ""} onChange={setQ} placeholder="№ або стислий зміст" label="Пошук документа" width={300} />}>
      {rows.length === 0 ? (
        <p style={{ ...muted, padding: "0 20px 16px" }}>{q ? "Нічого не знайдено." : "Документів поки немає."}</p>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <SortHeader label="№ / дата" active={sort.key === "no"} dir={sort.dir} onClick={() => sort.toggle("no")} />
              <th>Гриф</th>
              <th>Стислий зміст / резолюція</th>
              <SortHeader label="Строк" active={sort.key === "deadline"} dir={sort.dir} onClick={() => sort.toggle("deadline")} />
              <th>Розписано → виконавець</th>
              <th style={{ minWidth: 220 }}>Результат</th>
              <th>Справа</th>
              <SortHeader label="Стан" active={sort.key === "state"} dir={sort.dir} onClick={() => sort.toggle("state")} />
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.id} style={{ background: tone(d).row, cursor: "pointer" }} onClick={() => onOpen(d)}>
                <td>
                  <NoDate d={d} />
                </td>
                <td>{nameOf(items, d.classification_id) ?? <span style={muted}>—</span>}</td>
                <td>
                  <Summary d={d} />
                  {d.kind === "incoming" && <div style={muted}>{nameOf(items, d.resolution_id) ?? "без резолюції"}</div>}
                </td>
                <td style={{ whiteSpace: "nowrap" }}>{d.kind === "incoming" ? dmy(deadlineOf(d)) : "—"}</td>
                <td>
                  {d.kind === "prepared" ? (
                    <>
                      {d.executor?.name}
                      <div style={muted}>начальник {d.chief?.name}</div>
                    </>
                  ) : (
                    <>
                      {d.addressees.map((p) => p.name).join(", ")}
                      <div style={muted}>{d.executor ? `→ ${d.executor.name}` : "→ не призначено"}</div>
                    </>
                  )}
                </td>
                <td>
                  {nameOf(items, d.result_id) ?? <span style={muted}>—</span>}
                  {d.prepared_id && <div>→ {known.get(d.prepared_id) ?? "підготовлений"}</div>}
                  {doneNote(d) && <div style={muted}>{doneNote(d)}</div>}
                </td>
                <td>
                  <FilingCell d={d} />
                </td>
                <td>
                  <Pill t={tone(d)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

const field = (label: string, el: ReactNode, wide = false) => (
  <label className="field" style={wide ? { gridColumn: "1 / -1" } : undefined}>
    <span>{label}</span>
    {el}
  </label>
);
const grid = (children: ReactNode) => <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>{children}</div>;
const ROLE: Record<string, string> = { superchief: "суперначальник", chief: "начальник", user: "співробітник" };

function Choice({ items, kind, value, onChange, empty = "— не вказано —" }: { items: DictionaryItem[]; kind: string; value: number | null; onChange: (v: number | null) => void; empty?: string }) {
  return (
    <select className="sel full" value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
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

/** Search by surname; the chosen ones as pills with a cross, added one by one. */
function PeoplePicker({ people, chosen, onChange, single = false }: { people: PersonPick[]; chosen: PersonPick[]; onChange: (p: PersonPick[]) => void; single?: boolean }) {
  const [q, setQ] = useState("");
  const text = q.trim().toLowerCase();
  const found = text ? people.filter((p) => p.name.toLowerCase().startsWith(text) && !chosen.some((c) => c.id === p.id)).slice(0, 8) : [];
  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: chosen.length ? 8 : 0 }}>
        {chosen.map((p) => (
          <span key={p.id} className="pill" style={{ background: "var(--blue-bg)", color: "var(--blue)", display: "inline-flex", gap: 6, alignItems: "center" }}>
            {p.name}
            <button type="button" aria-label={`Прибрати ${p.name}`} onClick={() => onChange(chosen.filter((x) => x.id !== p.id))} style={{ border: 0, background: "none", color: "inherit", cursor: "pointer", padding: 0, fontSize: 15 }}>
              ×
            </button>
          </span>
        ))}
      </div>
      {!(single && chosen.length) && (
        <div style={{ position: "relative" }}>
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Почніть вводити прізвище…" aria-label="Пошук людини" />
          {found.length > 0 && (
            <div className="menu" style={{ top: 44, left: 0, right: "auto", width: 320 }}>
              {found.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  onClick={() => {
                    onChange([...chosen, p]);
                    setQ("");
                  }}
                >
                  {p.name} <span style={muted}>{ROLE[p.role]}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const message = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e));

function AddDialog({ user, lists, onClose, onSaved }: { user: User; lists: Lists; onClose: () => void; onSaved: (d: Doc) => void }) {
  const type = OVERSEER(user) ? "in" : "prep"; // the суперначальник registers, the others prepare
  const [number, setNumber] = useState("");
  const [date, setDate] = useState(todayIso());
  const [resolution, setResolution] = useState<number | null>(null);
  const [to, setTo] = useState<PersonPick[]>([]);
  const [deadline, setDeadline] = useState("");
  const [summary, setSummary] = useState("");
  const [grif, setGrif] = useState<number | null>(null);
  const chiefs = lists.people.filter((p) => p.role === "chief");
  const [chief, setChief] = useState<number | null>(user.role === "chief" ? user.id : chiefs[0]?.id ?? null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const doc =
        type === "in"
          ? await api.register({ number, doc_date: date, resolution_id: resolution, super_deadline: deadline, addressee_ids: to.map((p) => p.id) })
          : await api.createPrepared({ number, doc_date: date, chief_id: chief ?? 0, classification_id: grif, summary, copy_number: "", sheets: null });
      onSaved(doc);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Додати документ"
      width={680}
      onClose={onClose}
      footer={
        <>
          <button className="btn2" onClick={onClose}>
            Скасувати
          </button>
          <button className="btn1" disabled={busy || (type === "in" && !deadline)} onClick={save}>
            {type === "in" ? "Зареєструвати й розписати" : "Зберегти"}
          </button>
        </>
      }
    >
      <p style={{ ...muted, marginTop: 0 }}>{type === "in" ? "Вхідний документ." : "Підготовлений документ. Вхідні реєструє суперначальник."}</p>
      {type === "in" ? (
        <>
          {grid(
            <>
              {field("Вхідний №", <input className="input" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="1246" />)}
              {field("Дата", <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />)}
              {field("Резолюція", <Choice items={lists.items} kind="resolution" value={resolution} onChange={setResolution} />, true)}
              {field("На кого", <PeoplePicker people={lists.people.filter((p) => p.role !== "superchief")} chosen={to} onChange={setTo} />, true)}
              {field("Строк", <input className="input" type="date" value={deadline} min={date} onChange={(e) => setDeadline(e.target.value)} />)}
            </>,
          )}
          <p style={{ ...muted, marginTop: 14 }}>
            На начальників — хто з них перший, той призначить виконавця або виконає сам. Одразу на одного співробітника — той і виконує. Гриф, стислий зміст, примірник і аркуші допише виконавець.
          </p>
        </>
      ) : (
        grid(
          <>
            {field(
              "Номер з журналу РСВ",
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <b>13/</b>
                <input className="input" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="412" />
              </div>,
            )}
            {field("Дата", <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />)}
            {field("Стислий зміст", <input className="input" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Довідка щодо…" />, true)}
            {field("Гриф", <Choice items={lists.items} kind="classification" value={grif} onChange={setGrif} />)}
            {user.role === "chief"
              ? field("Начальник", <div>{user.name} (ви)</div>)
              : field(
                  "Мій начальник",
                  <select className="sel full" value={chief ?? ""} onChange={(e) => setChief(Number(e.target.value))}>
                    {chiefs.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>,
                )}
          </>,
        )
      )}
      {error && (
        <p className="error" role="alert" style={{ marginTop: 14 }}>
          {error}
        </p>
      )}
    </Modal>
  );
}

/** One document: what it says, and what this person may do with it now. */
function DocDialog({ doc, user, lists, mine, onClose, onChanged }: { doc: Doc; user: User; lists: Lists; mine: Doc[]; onClose: () => void; onChanged: (d?: Doc) => Promise<void> }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const act = async (call: () => Promise<Doc | void>, keepOpen = true) => {
    setBusy(true);
    setError("");
    try {
      const after = await call();
      await onChanged(keepOpen && after ? after : undefined);
      if (!keepOpen) onClose();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const executor = doc.executor?.id === user.id;
  const inRozpys = doc.addressees.some((p) => p.id === user.id) && user.role === "chief";
  const leads = OVERSEER(user) || (inRozpys && (!doc.chief || doc.chief.id === user.id));
  const items = lists.items;
  const subtitle =
    doc.kind === "prepared"
      ? `Підготовлений · автор ${doc.executor?.name} · начальник ${doc.chief?.name}`
      : `${nameOf(items, doc.resolution_id) ?? "без резолюції"} · строк ${dmy(doc.super_deadline)} · розписано ${doc.addressees.map((p) => p.name).join(", ")}`;
  return (
    <Modal title={`${doc.kind === "prepared" ? "" : "Вх. "}№ ${doc.number} від ${dmy(doc.doc_date)}`} subtitle={subtitle} width={720} onClose={onClose}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 14, flexWrap: "wrap" }}>
        <Pill t={tone(doc)} />
        {doc.executor && doc.kind === "incoming" && <span>виконавець {doc.executor.name}</span>}
        {doc.chief && doc.kind === "incoming" && <span style={muted}>· перевіряє {doc.chief.name}</span>}
        {doc.dept_deadline && <span style={muted}>· строк відділу {dmy(doc.dept_deadline)}</span>}
        {doneNote(doc) && <span style={muted}>· {doneNote(doc)}</span>}
      </div>
      {doc.note && doc.state !== "closed" && (
        <p style={{ background: "var(--warn-bg)", padding: "8px 12px", borderRadius: 8 }}>
          <b>Зауваження:</b> {doc.note}
        </p>
      )}
      {doc.state === "unassigned" && leads && <AssignBox doc={doc} user={user} people={lists.people} busy={busy} act={act} />}
      {((doc.state === "work" && executor) || (doc.kind === "prepared" && (executor || OVERSEER(user)))) && (
        <WorkBox doc={doc} user={user} lists={lists} mine={mine} busy={busy} act={act} />
      )}
      {doc.state !== "work" && !(doc.kind === "prepared" && (executor || OVERSEER(user))) && <ReadOnly doc={doc} items={items} />}
      {doc.state === "review" && leads && !executor && <ReviewBox doc={doc} busy={busy} act={act} />}
      {(doc.state === "work" || doc.state === "review") && leads && <ReassignBox doc={doc} user={user} people={lists.people} busy={busy} act={act} />}
      {doc.state === "closed" && leads && <ReopenBox doc={doc} busy={busy} act={act} />}
      {error && (
        <p className="error" role="alert" style={{ marginTop: 14 }}>
          {error}
        </p>
      )}
    </Modal>
  );
}

type Act = (call: () => Promise<Doc | void>, keepOpen?: boolean) => Promise<void>;

function ReadOnly({ doc, items }: { doc: Doc; items: DictionaryItem[] }) {
  return grid(
    <>
      {field("Стислий зміст", <div>{doc.summary || "—"}</div>, true)}
      {field("Гриф", <div>{nameOf(items, doc.classification_id) ?? "—"}</div>)}
      {field("№ примірника / аркушів", <div>{`${doc.copy_number || "—"} / ${doc.sheets ?? "—"}`}</div>)}
      {doc.kind === "incoming" && field("Результат", <div>{nameOf(items, doc.result_id) ?? "—"}</div>)}
      {field("Справа", <FilingCell d={doc} />)}
    </>,
  );
}

function AssignBox({ doc, user, people, busy, act }: { doc: Doc; user: User; people: PersonPick[]; busy: boolean; act: Act }) {
  const [who, setWho] = useState<PersonPick[]>([]);
  const [deadline, setDeadline] = useState("");
  const self = user.role === "chief";
  return (
    <section className="card" style={{ padding: 16, marginBottom: 14 }}>
      <h3 style={{ marginTop: 0 }}>Призначити виконавця</h3>
      {grid(
        <>
          {field("Співробітник", <PeoplePicker people={people.filter((p) => p.role === "user")} chosen={who} onChange={setWho} single />, true)}
          {field(`Строк відділу (не пізніше ${dmy(doc.super_deadline)})`, <input className="input" type="date" value={deadline} max={doc.super_deadline} onChange={(e) => setDeadline(e.target.value)} />)}
        </>,
      )}
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button className="btn1" disabled={busy || !who.length} onClick={() => act(() => api.assign(doc.id, who[0].id, deadline || null))}>
          Призначити
        </button>
        {self && (
          <button className="btn2" disabled={busy} onClick={() => act(() => api.assign(doc.id, user.id, null))}>
            Виконаю сам
          </button>
        )}
      </div>
    </section>
  );
}

function ReassignBox({ doc, user, people, busy, act }: { doc: Doc; user: User; people: PersonPick[]; busy: boolean; act: Act }) {
  const [who, setWho] = useState<PersonPick[]>([]);
  const allowed = people.filter((p) => p.role === "user" || (OVERSEER(user) && doc.addressees.some((a) => a.id === p.id && p.role === "chief")));
  return (
    <details style={{ marginTop: 14 }}>
      <summary>Змінити виконавця{OVERSEER(user) ? " або передати іншому начальнику з розпису" : ""}</summary>
      <div style={{ marginTop: 10 }}>
        <PeoplePicker people={allowed} chosen={who} onChange={setWho} single />
        <button className="btn2" style={{ marginTop: 10 }} disabled={busy || !who.length} onClick={() => act(() => api.reassign(doc.id, who[0].id, null))}>
          Змінити
        </button>
      </div>
    </details>
  );
}

function ReviewBox({ doc, busy, act }: { doc: Doc; busy: boolean; act: Act }) {
  const [note, setNote] = useState("");
  return (
    <section className="card" style={{ padding: 16, marginTop: 14 }}>
      <h3 style={{ marginTop: 0 }}>Перевірка</h3>
      <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Зауваження, якщо повертаєте на доопрацювання" style={{ width: "100%" }} />
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button className="btn1" disabled={busy} onClick={() => act(() => api.approve(doc.id))}>
          Закрити
        </button>
        <button className="btn2" disabled={busy || !note.trim()} onClick={() => act(() => api.sendBack(doc.id, note))}>
          Повернути
        </button>
      </div>
    </section>
  );
}

function ReopenBox({ doc, busy, act }: { doc: Doc; busy: boolean; act: Act }) {
  const [reason, setReason] = useState("");
  return (
    <details style={{ marginTop: 14 }}>
      <summary>Відкрити знову</summary>
      <textarea className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Чому відкриваєте" style={{ width: "100%", marginTop: 10 }} />
      <button className="btn2" style={{ marginTop: 10 }} disabled={busy || !reason.trim()} onClick={() => act(() => api.reopen(doc.id, reason))}>
        Відкрити знову
      </button>
    </details>
  );
}

/** The executor's form (incoming «В роботі») or the author's (prepared). */
function WorkBox({ doc, user, lists, mine, busy, act }: { doc: Doc; user: User; lists: Lists; mine: Doc[]; busy: boolean; act: Act }) {
  const prepared = doc.kind === "prepared";
  const [summary, setSummary] = useState(doc.summary);
  const [grif, setGrif] = useState(doc.classification_id);
  const [copy, setCopy] = useState(doc.copy_number);
  const [sheets, setSheets] = useState(doc.sheets ? String(doc.sheets) : "");
  const [result, setResult] = useState(doc.result_id);
  const [link, setLink] = useState(doc.prepared_id);
  const [date, setDate] = useState(doc.doc_date);
  const [chief, setChief] = useState(doc.chief?.id ?? 0);
  const [newNumber, setNewNumber] = useState("");
  const myPrepared = mine.filter((d) => d.kind === "prepared" && d.executor?.id === doc.executor?.id);
  const fields = (): DocFields => ({
    classification_id: grif,
    summary,
    copy_number: copy,
    sheets: sheets.trim() ? Number(sheets) : null,
    ...(prepared ? {} : { result_id: result, prepared_id: link }),
  });
  const save = () => (prepared ? api.editPrepared(doc.id, { doc_date: date, chief_id: chief, ...fields() }) : api.fill(doc.id, fields()));
  const createLinked = async () => {
    const made = await api.createPrepared({ number: newNumber, doc_date: todayIso(), chief_id: doc.chief?.id ?? lists.people.find((p) => p.role === "chief")?.id ?? 0, classification_id: grif, summary: "", copy_number: "", sheets: null });
    setLink(made.id);
    setNewNumber("");
    return api.fill(doc.id, { ...fields(), prepared_id: made.id });
  };
  return (
    <>
      {grid(
        <>
          {field("Стислий зміст", <input className="input" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Рапорт 1 управління — зміни до штату" />, true)}
          {field("Гриф", <Choice items={lists.items} kind="classification" value={grif} onChange={setGrif} />)}
          {prepared && field("Дата", <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />)}
          {field("№ примірника", <input className="input" value={copy} onChange={(e) => setCopy(e.target.value)} placeholder="1" />)}
          {field("Аркушів", <input className="input" inputMode="numeric" value={sheets} onChange={(e) => setSheets(e.target.value.replace(/\D/g, ""))} placeholder="3" />)}
          {prepared &&
            user.role !== "chief" &&
            field(
              "Начальник",
              <select className="sel full" value={chief} onChange={(e) => setChief(Number(e.target.value))}>
                {lists.people
                  .filter((p) => p.role === "chief")
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>,
            )}
          {!prepared && field("Результат виконання", <Choice items={lists.items} kind="result" value={result} onChange={setResult} />, true)}
          {!prepared &&
            field(
              "Підготовлений документ (для «Створено документ»)",
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <select className="sel" value={link ?? ""} onChange={(e) => setLink(e.target.value ? Number(e.target.value) : null)}>
                  <option value="">— немає —</option>
                  {myPrepared.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.number} від {dmy(p.doc_date)} {p.summary && `— ${p.summary}`}
                    </option>
                  ))}
                </select>
                <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                  13/
                  <input className="input" style={{ width: 90 }} value={newNumber} onChange={(e) => setNewNumber(e.target.value)} placeholder="412" aria-label="Номер нового підготовленого" />
                  <button type="button" className="btn2" disabled={busy || !newNumber.trim()} onClick={() => act(createLinked)}>
                    + Створити
                  </button>
                </span>
              </div>,
              true,
            )}
        </>,
      )}
      <CaseBox doc={doc} busy={busy} act={act} />
      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <button className="btn2" disabled={busy} onClick={() => act(save)}>
          Зберегти
        </button>
        {!prepared && (
          <button
            className="btn1"
            disabled={busy || !summary.trim()}
            title={summary.trim() ? undefined : "Спершу заповніть стислий зміст"}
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
      {!prepared && !summary.trim() && <p style={{ color: "var(--warn)", fontSize: 13, marginTop: 10 }}>«Виконано» стане доступним, коли заповните стислий зміст.</p>}
    </>
  );
}

/** Into a справа from the list, or a new one (whoever starts it answers for it). */
function CaseBox({ doc, busy, act }: { doc: Doc; busy: boolean; act: Act }) {
  const [choices, setChoices] = useState<{ id: number; number: string; title: string }[]>([]);
  const [pick, setPick] = useState<string>(doc.filing ? String(doc.filing.case_id) : "");
  const [number, setNumber] = useState("");
  const [title, setTitle] = useState("");
  useEffect(() => {
    api.caseChoices().then(setChoices, () => setChoices([]));
  }, []);
  const fresh = pick === "new";
  const changed = fresh ? number.trim() !== "" : pick !== "" && pick !== String(doc.filing?.case_id ?? "");
  return (
    <section style={{ marginTop: 14, borderTop: "1px solid var(--line)", paddingTop: 14 }}>
      <label className="field">
        <span>Справа {doc.filing && <span style={muted}>· зараз {doc.filing.case_number}, відповідальний {doc.filing.responsible.name}</span>}</span>
        <select className="sel full" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">— ще не долучено —</option>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.number} {c.title}
            </option>
          ))}
          <option value="new">+ Нова справа…</option>
        </select>
      </label>
      {fresh && (
        <div style={{ display: "grid", gridTemplateColumns: "140px 1fr", gap: 8, marginTop: 8 }}>
          <input className="input" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="№ справи" aria-label="№ нової справи" />
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Назва" aria-label="Назва нової справи" />
          <span style={{ ...muted, gridColumn: "1 / -1" }}>Хто заводить справу, той за неї відповідальний — допише том і аркуші.</span>
        </div>
      )}
      {changed && (
        <button
          type="button"
          className="btn2"
          style={{ marginTop: 8 }}
          disabled={busy}
          onClick={() => act(() => api.fileDocument(doc.id, fresh ? { number, title } : { case_id: Number(pick) }))}
        >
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
  if (!cases) return error ? <p className="error">{error}</p> : <Loading />;
  const mineWaiting = cases.filter((c) => c.responsible.id === user.id && c.waiting > 0);
  const responsible = card && (card.responsible.id === user.id || OVERSEER(user));
  return (
    <>
      {mineWaiting.length > 0 && (
        <section className="card" style={{ border: "1px solid var(--warn)", background: "var(--warn-bg)", padding: "12px 20px" }}>
          <b>
            До ваших справ долучено документи без тому й аркушів: {mineWaiting.reduce((n, c) => n + c.waiting, 0)}.
          </b>{" "}
          Відкрийте справу ({mineWaiting.map((c) => c.number).join(", ")}) і впишіть том і аркуші.
        </section>
      )}
      <Card title={OVERSEER(user) ? "Усі справи" : user.role === "chief" ? "Мої справи і справи моїх підлеглих" : "Мої справи"}>
        {cases.length === 0 ? (
          <p style={{ ...muted, padding: "0 20px 16px" }}>Справ поки немає. Справу заводять, коли долучають до неї документ.</p>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>№ справи</th>
                <th>Назва</th>
                <th>Відповідальний</th>
                <th>Чекають тому й аркушів</th>
              </tr>
            </thead>
            <tbody>
              {cases.map((c) => (
                <tr key={c.id} onClick={() => setOpen(c.id)} style={{ cursor: "pointer", background: c.id === open ? "#f2f6ff" : undefined }}>
                  <td>
                    <b>{c.number}</b>
                  </td>
                  <td>{c.title || <span style={muted}>—</span>}</td>
                  <td>{c.responsible.name}</td>
                  <td>{c.waiting ? <span style={{ color: "var(--warn)" }}>{c.waiting}</span> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {card && card.id === open && (
        <Card
          title={`Справа ${card.number}${card.title ? ` «${card.title}»` : ""}: документи`}
          right={OVERSEER(user) && <ResponsiblePicker card={card} people={people} onSaved={(c) => (setCard(c), load())} />}
        >
          <table className="tbl">
            <thead>
              <tr>
                <th>Документ</th>
                <th>Том</th>
                <th>Аркуші</th>
                <th>Де зараз</th>
                {responsible && <th />}
              </tr>
            </thead>
            <tbody>
              {card.entries.map((e) =>
                responsible ? (
                  <FilingRow
                    key={e.document_id}
                    entry={e}
                    onSaved={async () => {
                      setCard(await api.caseCard(card.id));
                      await Promise.all([load(), onChanged()]);
                    }}
                  />
                ) : (
                  <tr key={e.document_id}>
                    <td>
                      <b>{e.number}</b>
                      <div style={muted}>{dmy(e.doc_date)}</div>
                    </td>
                    <td>{e.volume ?? "—"}</td>
                    <td>{e.sheets || "—"}</td>
                    <td>{e.location_label}</td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </Card>
      )}
      {error && <p className="error">{error}</p>}
    </>
  );
}

function FilingRow({ entry, onSaved }: { entry: CaseCard["entries"][number]; onSaved: () => Promise<void> }) {
  const [volume, setVolume] = useState(entry.volume ? String(entry.volume) : "");
  const [sheets, setSheets] = useState(entry.sheets);
  const [location, setLocation] = useState<Location>(entry.location);
  const [error, setError] = useState("");
  const dirty = volume !== (entry.volume ? String(entry.volume) : "") || sheets !== entry.sheets || location !== entry.location;
  return (
    <tr style={{ background: entry.volume ? undefined : "var(--warn-bg)" }}>
      <td>
        <b>{entry.number}</b>
        <div style={muted}>{dmy(entry.doc_date)}</div>
      </td>
      <td>
        <input className="input" style={{ width: 70 }} inputMode="numeric" value={volume} onChange={(e) => setVolume(e.target.value.replace(/\D/g, ""))} placeholder="—" aria-label={`Том, № ${entry.number}`} />
      </td>
      <td>
        <input className="input" style={{ width: 110 }} value={sheets} onChange={(e) => setSheets(e.target.value)} placeholder="14–15" aria-label={`Аркуші, № ${entry.number}`} />
      </td>
      <td>
        <select className="sel" value={location} onChange={(e) => setLocation(e.target.value as Location)} aria-label={`Де зараз, № ${entry.number}`}>
          {LOCATIONS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </td>
      <td style={{ textAlign: "right" }}>
        {error && <span className="error">{error} </span>}
        <button
          className="btn1 small"
          disabled={!dirty}
          onClick={async () => {
            try {
              await api.fillFiling(entry.document_id, volume ? Number(volume) : null, sheets, location);
              setError("");
              await onSaved();
            } catch (e) {
              setError(message(e));
            }
          }}
        >
          Зберегти
        </button>
      </td>
    </tr>
  );
}

function ResponsiblePicker({ card, people, onSaved }: { card: CaseCard; people: PersonPick[]; onSaved: (c: CaseCard) => void }) {
  const [error, setError] = useState("");
  const change = async (id: number) => {
    try {
      onSaved(await api.setResponsible(card.id, id));
      setError("");
    } catch (e) {
      setError(message(e));
    }
  };
  return (
    <label className="field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <span>Відповідальний</span>
      {error && <span className="error">{error}</span>}
      <select className="sel" value={card.responsible.id} onChange={(e) => change(Number(e.target.value))}>
        {people
          .filter((p) => p.role !== "superchief")
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
      </select>
    </label>
  );
}
