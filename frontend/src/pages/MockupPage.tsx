/* Макет екранів документообігу на вигаданих даних (PLAN.md, етапи 3–5), версія після огляду
   21.12 ввечері: Огляд / Документи / Мої документи / Справи, прострочений рядок увесь червоний,
   без «вид» і «звідки», без додатків, без «головного» начальника. Нічого не зберігає. */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { compare, Modal, SearchBox, SortHeader, useSort } from "../components/ui";

const TODAY = new Date("2026-12-21");
const RED_DAYS = 5; // поріг червоного (налаштування адміна)
const ME = "Шевченко А.";

type Who = "super" | "chief" | "user";
type Doc = {
  no: string;
  date: string;
  grif: string | null; // дописує виконавець
  summary: string | null; // поле є завжди, без нього не закрити
  resolution: string;
  deadline: string;
  to: string[]; // на кого розписав суперначальник: начальники або одразу співробітник
  executor: string | null;
  result: string | null;
  linked: string | null; // підготовлений, створений за результатом
  doneAt: string | null;
  review: "open" | "done" | "approved";
  caseNo: string | null;
  filed: boolean; // відповідальний за справу вже вписав том і аркуші
};

const DOCS: Doc[] = [
  { no: "1245", date: "2026-12-19", grif: null, summary: null, resolution: "До виконання", deadline: "2027-01-18", to: ["Мельник А."], executor: null, result: null, linked: null, doneAt: null, review: "open", caseNo: null, filed: false },
  { no: "1238", date: "2026-12-15", grif: "Без грифу", summary: "Лист КМУ щодо звітності за 2026 рік", resolution: "Підготувати пропозиції", deadline: "2026-12-24", to: ["Мельник А.", "Ткаченко О."], executor: ME, result: null, linked: null, doneAt: null, review: "open", caseNo: null, filed: false },
  { no: "1201", date: "2026-12-01", grif: "ДСК", summary: "Наказ про чергування у святкові дні", resolution: "До виконання", deadline: "2026-12-18", to: ["Ткаченко О."], executor: "Бондар І.", result: null, linked: null, doneAt: null, review: "open", caseNo: null, filed: false },
  { no: "1199", date: "2026-11-28", grif: null, summary: null, resolution: "Доповісти", deadline: "2027-01-10", to: ["Шевченко А."], executor: ME, result: null, linked: null, doneAt: null, review: "open", caseNo: null, filed: false },
  { no: "1187", date: "2026-11-20", grif: "ДСК", summary: "Доповідна 11 управління: стан обліку майна", resolution: "Врахувати в роботі", deadline: "2026-12-20", to: ["Ткаченко О."], executor: "Коваль Д.", result: "Створено документ", linked: "13/482", doneAt: "2026-12-16", review: "done", caseNo: "02-14", filed: false },
  { no: "1150", date: "2026-11-05", grif: "Без грифу", summary: "Запит Міноборони щодо інформації", resolution: "До виконання", deadline: "2026-12-05", to: ["Мельник А."], executor: "Бондар І.", result: "Відпрацьовано", linked: null, doneAt: "2026-12-03", review: "approved", caseNo: "02-11", filed: true },
];

type Tone = { label: string; fg: string; bg: string; order: number; row?: string };

/** Колір рахується сам із того, що вже є (docs/domain.md, «Строки і кольори»). */
function tone(d: Doc): Tone {
  if (d.review === "approved") return { label: "Закрито", fg: "#475467", bg: "var(--none-bg)", order: 6 };
  if (d.review === "done") return { label: "На перевірці", fg: "var(--man)", bg: "var(--man-bg)", order: 5 };
  if (!d.executor) return { label: "Без виконавця", fg: "var(--warn)", bg: "var(--warn-bg)", order: 1 };
  const left = days(d.deadline);
  if (left < 0) return { label: `Прострочено на ${-left} дн.`, fg: "#fff", bg: "var(--err)", order: 0, row: "#fde8e7" };
  if (left <= RED_DAYS) return { label: `Залишилось ${left} дн.`, fg: "var(--err)", bg: "var(--err-bg)", order: 2 };
  return { label: "В роботі", fg: "var(--blue)", bg: "var(--blue-bg)", order: 3 };
}

const days = (iso: string) => Math.round((new Date(iso).getTime() - TODAY.getTime()) / 86_400_000);
const dmy = (iso: string) => iso.split("-").reverse().join(".");
const muted = { color: "var(--muted)", fontSize: 13 } as const;

function doneNote(d: Doc): string | null {
  if (!d.doneAt) return null;
  const ahead = Math.round((new Date(d.deadline).getTime() - new Date(d.doneAt).getTime()) / 86_400_000);
  return ahead >= 0 ? `виконано ${dmy(d.doneAt)}, за ${ahead} дн. до строку` : `виконано ${dmy(d.doneAt)}, із запізненням ${-ahead} дн.`;
}

function Pill({ t }: { t: Tone }) {
  return (
    <span className="pill" style={{ color: t.fg, background: t.bg, whiteSpace: "nowrap" }}>
      {t.label}
    </span>
  );
}

const NoDate = ({ d }: { d: Doc }) => (
  <>
    <b>{d.no}</b>
    <div style={muted}>{dmy(d.date)}</div>
  </>
);

const Summary = ({ d }: { d: Doc }) =>
  d.summary ? <>{d.summary}</> : <span style={{ ...muted, fontStyle: "italic" }}>стислий зміст ще не заповнено</span>;

type View = "overview" | "docs" | "mine" | "cases";
type Key = "no" | "deadline" | "state";

export default function MockupPage() {
  const [who, setWho] = useState<Who>("super");
  const [view, setView] = useState<View>("overview");
  const [adding, setAdding] = useState(false);
  const [working, setWorking] = useState<Doc | null>(null);
  const [assigning, setAssigning] = useState<Doc | null>(null);
  useEffect(() => {
    document.title = "Макет — dilovod";
  }, []);

  const tabs: [View, string][] = [
    ["overview", "Огляд"],
    ["docs", "Документи"],
    ["mine", "Мої документи"],
    ["cases", "Справи"],
  ];
  return (
    <>
      <header className="topbar with-tabs">
        <div>
          <div className="eyebrow">Макет на вигаданих даних · сьогодні {dmy("2026-12-21")}</div>
          <h1 id="page-title" tabIndex={-1}>
            {tabs.find(([id]) => id === view)?.[1]}
          </h1>
        </div>
        <span className="spacer" />
        <label className="field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <span>Дивитися як</span>
          <select className="sel" value={who} onChange={(e) => setWho(e.target.value as Who)}>
            <option value="super">суперначальник</option>
            <option value="chief">начальник (Мельник А.)</option>
            <option value="user">співробітник ({ME})</option>
          </select>
        </label>
        <button className="btn1" onClick={() => setAdding(true)}>
          + Додати
        </button>
        <nav className="tabs" aria-label="Розділ">
          {tabs.map(([id, label]) => (
            <a key={id} href="#" className={view === id ? "active" : ""} onClick={(e) => (e.preventDefault(), setView(id))}>
              {label}
            </a>
          ))}
        </nav>
      </header>
      <div className="content">
        {view === "overview" && <Overview who={who} />}
        {view === "docs" && <DocsTable rows={visible(who)} lead={who !== "user"} chief={who === "chief"} onAssign={setAssigning} />}
        {view === "mine" && <Mine onWork={setWorking} />}
        {view === "cases" && <Cases who={who} />}
      </div>
      {adding && <AddDialog who={who} onClose={() => setAdding(false)} />}
      {working && <WorkDialog doc={working} onClose={() => setWorking(null)} />}
      {assigning && <AssignDialog doc={assigning} onClose={() => setAssigning(null)} />}
    </>
  );
}

/** Суперначальник — усі; начальник — де він у резолюції; співробітник — де він виконавець. */
const visible = (who: Who) => DOCS.filter((d) => who === "super" || (who === "chief" ? d.to.includes("Мельник А.") : d.executor === ME));

function Overview({ who }: { who: Who }) {
  const rows = visible(who);
  const count = (order: number) => rows.filter((d) => tone(d).order === order).length;
  const tiles: [string, number, string][] =
    who === "user"
      ? [
          ["Прийшло мені", rows.filter((d) => d.review === "open").length, "var(--blue)"],
          ["Строк спливає", count(2), "var(--err)"],
          ["Прострочено", count(0), "var(--err)"],
          ["Без стислого змісту", rows.filter((d) => !d.summary).length, "var(--warn)"],
        ]
      : [
          ["Без виконавця", count(1), "var(--warn)"],
          ["В роботі", count(3), "var(--blue)"],
          ["Строк спливає", count(2), "var(--err)"],
          ["Прострочено", count(0), "var(--err)"],
          ["На перевірці", count(5), "var(--man)"],
        ];
  const urgent = [...rows].filter((d) => tone(d).order <= 2).sort((a, b) => tone(a).order - tone(b).order);
  const people = who === "user" ? [] : Array.from(new Set(rows.map((d) => d.executor).filter((x): x is string => !!x)));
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
      <Card title={who === "user" ? "Що треба зробити першим" : "Потребує уваги"}>
        <table className="tbl">
          <tbody>
            {urgent.map((d) => (
              <tr key={d.no} style={{ background: tone(d).row }}>
                <td style={{ width: 110 }}>
                  <NoDate d={d} />
                </td>
                <td>
                  <Summary d={d} />
                  <div style={muted}>
                    {d.resolution} · строк {dmy(d.deadline)}
                  </div>
                </td>
                {who !== "user" && <td>{d.executor ?? <span style={muted}>виконавця не призначено</span>}</td>}
                <td style={{ textAlign: "right" }}>
                  <Pill t={tone(d)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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
                const mine = rows.filter((d) => d.executor === p);
                const n = (o: number) => mine.filter((d) => tone(d).order === o).length;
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

function DocsTable({ rows: all, lead, chief, onAssign }: { rows: Doc[]; lead: boolean; chief: boolean; onAssign: (d: Doc) => void }) {
  const [q, setQ] = useState("");
  const sort = useSort<Key>("state", 1);
  const rows = useMemo(() => {
    const text = q.trim().toLowerCase();
    const key: Record<Key, (d: Doc) => string | number> = { no: (d) => d.no, deadline: (d) => d.deadline, state: (d) => tone(d).order };
    return all.filter((d) => !text || `${d.no} ${d.summary ?? ""} ${d.resolution}`.toLowerCase().includes(text)).sort((a, b) => compare(key[sort.key](a), key[sort.key](b)) * sort.dir);
  }, [all, q, sort.key, sort.dir]);
  return (
    <Card title="Усі документи, які я бачу" right={<SearchBox value={q} onChange={setQ} placeholder="№, стислий зміст, резолюція" label="Пошук документа" width={300} />}>
      <table className="tbl">
        <thead>
          <tr>
            <SortHeader label="Вх. № / дата" active={sort.key === "no"} dir={sort.dir} onClick={() => sort.toggle("no")} />
            <th>Гриф</th>
            <th>Стислий зміст / резолюція</th>
            <SortHeader label="Строк" active={sort.key === "deadline"} dir={sort.dir} onClick={() => sort.toggle("deadline")} />
            {lead && <th>Розписано → виконавець</th>}
            <th style={{ minWidth: 220 }}>Результат</th>
            <th>Справа</th>
            <SortHeader label="Стан" active={sort.key === "state"} dir={sort.dir} onClick={() => sort.toggle("state")} />
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.no} style={{ background: tone(d).row }}>
              <td>
                <NoDate d={d} />
              </td>
              <td>{d.grif ?? <span style={muted}>—</span>}</td>
              <td>
                <Summary d={d} />
                <div style={muted}>{d.resolution}</div>
              </td>
              <td style={{ whiteSpace: "nowrap" }}>{dmy(d.deadline)}</td>
              {lead && (
                <td>
                  {d.to.join(", ")}
                  <div>
                    {d.executor ? (
                      `→ ${d.executor}`
                    ) : chief ? (
                      <button className="btn1 small" style={{ marginTop: 4 }} onClick={() => onAssign(d)}>
                        Розписати
                      </button>
                    ) : (
                      <span style={{ color: "var(--muted)" }}>→ не призначено</span>
                    )}
                  </div>
                </td>
              )}
              <td>
                {d.result ?? <span style={muted}>—</span>}
                {d.linked && (
                  <div>
                    <a href="#" onClick={(e) => e.preventDefault()}>
                      → {d.linked}
                    </a>
                  </div>
                )}
                {doneNote(d) && <div style={muted}>{doneNote(d)}</div>}
              </td>
              <td title={d.caseNo ? "Відповідальна за справу: Лисенко Т." : undefined}>{d.caseNo ?? "—"}</td>
              <td>
                <Pill t={tone(d)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function Mine({ onWork }: { onWork: (d: Doc) => void }) {
  const rows = DOCS.filter((d) => d.executor === ME);
  return (
    <Card title={`Розписано на мене (${ME})`}>
      <table className="tbl">
        <thead>
          <tr>
            <th>Вх. № / дата</th>
            <th>Стислий зміст / резолюція</th>
            <th>Строк</th>
            <th>Розписано</th>
            <th>Стан</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.no} style={{ background: tone(d).row }}>
              <td>
                <NoDate d={d} />
              </td>
              <td>
                <Summary d={d} />
                <div style={muted}>{d.resolution}</div>
              </td>
              <td style={{ whiteSpace: "nowrap" }}>{dmy(d.deadline)}</td>
              <td>{d.to.join(", ")}</td>
              <td>
                <Pill t={tone(d)} />
              </td>
              <td style={{ textAlign: "right" }}>
                <button className="btn1 small" onClick={() => onWork(d)}>
                  Відпрацювати
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

const CASES = [
  { no: "02-11", title: "Листування з Міноборони", grif: "Без грифу", owner: "Лисенко Т.", chief: "Мельник А.", sheets: 96 },
  { no: "02-14", title: "Облік майна", grif: "ДСК", owner: "Лисенко Т.", chief: "Ткаченко О.", sheets: 214 },
  { no: "03-02", title: "Накази з основної діяльності", grif: "ДСК", owner: "Бондар І.", chief: "Мельник А.", sheets: 340 },
];

function Cases({ who }: { who: Who }) {
  const waiting = who === "user" ? DOCS.filter((d) => d.caseNo && !d.filed) : [];
  const shown = CASES.filter((c) => who === "super" || (who === "chief" ? c.chief === "Мельник А." : c.owner === ME || c.owner === "Лисенко Т."));
  const [open, setOpen] = useState(shown[0]?.no ?? "");
  const current = shown.find((c) => c.no === open);
  return (
    <>
      {waiting.length > 0 && (
        <section className="card" style={{ border: "1px solid var(--warn)", background: "var(--warn-bg)", overflow: "hidden" }}>
          <div className="card-head">
            <h2>Призначені до ваших справ: {waiting.length} — впишіть том і аркуші</h2>
          </div>
          <table className="tbl">
            <tbody>
              {waiting.map((d) => (
                <tr key={d.no}>
                  <td>
                    <NoDate d={d} />
                  </td>
                  <td>
                    <Summary d={d} />
                    <div style={muted}>
                      до справи {d.caseNo} · долучив {d.executor}, {d.doneAt && dmy(d.doneAt)}
                    </div>
                  </td>
                  <td>
                    <input className="input" style={{ width: 70 }} placeholder="Том" aria-label="Том" />
                  </td>
                  <td>
                    <input className="input" style={{ width: 120 }} placeholder="Аркуші" aria-label="Аркуші" />
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <button className="btn1 small">Зберегти</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <Card title={who === "super" ? "Усі справи" : who === "chief" ? "Справи моїх підлеглих" : "Мої справи"}>
        <table className="tbl">
          <thead>
            <tr>
              <th>№ справи</th>
              <th>Назва</th>
              <th>Гриф</th>
              <th>Відповідальний</th>
              <th>Аркушів</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((c) => (
              <tr key={c.no} onClick={() => setOpen(c.no)} style={{ cursor: "pointer", background: c.no === open ? "#f2f6ff" : undefined }}>
                <td>
                  <b>{c.no}</b>
                </td>
                <td>{c.title}</td>
                <td>{c.grif}</td>
                <td>{c.owner}</td>
                <td>{c.sheets}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {current && (
        <Card title={`Справа ${current.no} «${current.title}»: документи`} right={<span style={muted}>аркушів рахується з долучень</span>}>
          <table className="tbl">
            <thead>
              <tr>
                <th>Документ</th>
                <th>Стислий зміст</th>
                <th>Долучив</th>
                <th>Том</th>
                <th>Аркуші</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <b>1187</b>
                  <div style={muted}>20.11.2026</div>
                </td>
                <td>Доповідна 11 управління: стан обліку майна</td>
                <td>
                  Коваль Д.<div style={muted}>16.12.2026</div>
                </td>
                <td>—</td>
                <td>
                  —<div style={muted}>чекає відповідального</div>
                </td>
              </tr>
              <tr>
                <td>
                  <b>1102</b>
                  <div style={muted}>28.11.2026</div>
                </td>
                <td>Лист 2 управління: інвентаризація</td>
                <td>
                  Бондар І.<div style={muted}>02.12.2026</div>
                </td>
                <td>2</td>
                <td>
                  201–214<div style={muted}>Лисенко Т., 03.12.2026</div>
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}

const field = (label: string, el: ReactNode, wide = false) => (
  <label className="field" style={wide ? { gridColumn: "1 / -1" } : undefined}>
    <span>{label}</span>
    {el}
  </label>
);
const sel = (options: string[], value?: string) => (
  <select className="sel full" defaultValue={value ?? options[0]}>
    {options.map((o) => (
      <option key={o}>{o}</option>
    ))}
  </select>
);
const grid = (children: ReactNode) => <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>{children}</div>;

const PEOPLE = [
  ["Мельник А.", "начальник"],
  ["Ткаченко О.", "начальник"],
  ["Шевченко А.", "співробітник"],
  ["Бондар І.", "співробітник"],
  ["Коваль Д.", "співробітник"],
  ["Лисенко Т.", "співробітник"],
];

/** Пошук людини за прізвищем; обрані — «пігулками» з хрестиком, додаються по одному. */
function PeoplePicker({ initial, single = false }: { initial: string[]; single?: boolean }) {
  const [chosen, setChosen] = useState(initial);
  const [q, setQ] = useState("");
  const found = q.trim() ? PEOPLE.filter(([n]) => n.toLowerCase().startsWith(q.trim().toLowerCase()) && !chosen.includes(n)) : [];
  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: chosen.length ? 8 : 0 }}>
        {chosen.map((n) => (
          <span key={n} className="pill" style={{ background: "var(--blue-bg)", color: "var(--blue)", display: "inline-flex", gap: 6, alignItems: "center" }}>
            {n}
            <button type="button" aria-label={`Прибрати ${n}`} onClick={() => setChosen(chosen.filter((x) => x !== n))} style={{ border: 0, background: "none", color: "inherit", cursor: "pointer", padding: 0, fontSize: 15 }}>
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
              {found.map(([n, role]) => (
                <button
                  type="button"
                  key={n}
                  onClick={() => {
                    setChosen([...chosen, n]);
                    setQ("");
                  }}
                >
                  {n} <span style={muted}>{role}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Начальник: залишити документ на собі або розписати на когось одного. */
function AssignDialog({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const [mode, setMode] = useState<"self" | "other">("other");
  return (
    <Modal
      title={`Розписати вх. № ${doc.no} від ${dmy(doc.date)}`}
      subtitle={`${doc.resolution} · строк суперначальника ${dmy(doc.deadline)}`}
      width={600}
      onClose={onClose}
      footer={
        <>
          <button className="btn2" onClick={onClose}>
            Скасувати
          </button>
          <button className="btn1" onClick={onClose}>
            {mode === "self" ? "Залишити на собі" : "Розписати"}
          </button>
        </>
      }
    >
      <div className="seg2" role="radiogroup" aria-label="Кому" style={{ marginBottom: 16 }}>
        <button type="button" role="radio" aria-checked={mode === "other"} className={mode === "other" ? "on" : ""} onClick={() => setMode("other")}>
          На співробітника
        </button>
        <button type="button" role="radio" aria-checked={mode === "self"} className={mode === "self" ? "on" : ""} onClick={() => setMode("self")}>
          Виконаю сам
        </button>
      </div>
      {grid(
        <>
          {mode === "other" && field("Виконавець", <PeoplePicker initial={[]} single />, true)}
          {field("Строк відділу (не пізніше 18.01.2027)", <input className="input" type="date" defaultValue="2027-01-15" max="2027-01-18" />)}
        </>,
      )}
    </Modal>
  );
}

function AddDialog({ who, onClose }: { who: Who; onClose: () => void }) {
  const [type, setType] = useState<"in" | "prep">(who === "super" ? "in" : "prep");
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
          <button className="btn1" onClick={onClose}>
            {type === "in" ? "Зареєструвати й розписати" : "Зберегти"}
          </button>
        </>
      }
    >
      <div className="seg2" role="radiogroup" aria-label="Тип" style={{ marginBottom: 16 }}>
        <button type="button" role="radio" aria-checked={type === "in"} className={type === "in" ? "on" : ""} onClick={() => setType("in")}>
          Вхідний
        </button>
        <button type="button" role="radio" aria-checked={type === "prep"} className={type === "prep" ? "on" : ""} onClick={() => setType("prep")}>
          Підготовлений
        </button>
      </div>
      {type === "in" ? (
        <>
          {grid(
            <>
              {field("Вхідний №", <input className="input" placeholder="1246" />)}
              {field("Дата", <input className="input" type="date" defaultValue="2026-12-21" />)}
              {field("Резолюція", sel(["До виконання", "Доповісти", "Врахувати в роботі", "Підготувати пропозиції"]), true)}
              {field("На кого", <PeoplePicker initial={["Мельник А."]} />, true)}
              {field("Строк", <input className="input" type="date" defaultValue="2027-01-20" />)}
            </>,
          )}
          <p style={{ ...muted, marginTop: 14 }}>
            На начальника — він сам розпише далі або залишить на собі. Одразу на співробітника — той і виконує. Гриф, стислий зміст, примірник і аркуші допише виконавець.
          </p>
        </>
      ) : (
        grid(
          <>
            {field("Номер", <input className="input" defaultValue="13/" />)}
            {field("Дата", <input className="input" type="date" defaultValue="2026-12-21" />)}
            {field("Стислий зміст", <input className="input" placeholder="Довідка щодо…" />, true)}
            {field("Гриф", sel(["Без грифу", "ДСК"]))}
            {field("Мій начальник", sel(["Мельник А.", "Ткаченко О."]))}
          </>,
        )
      )}
    </Modal>
  );
}

function WorkDialog({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const [summary, setSummary] = useState(doc.summary ?? "");
  const [result, setResult] = useState("Відпрацьовано");
  return (
    <Modal
      title={`Вх. № ${doc.no} від ${dmy(doc.date)}`}
      subtitle={`${doc.resolution} · строк ${dmy(doc.deadline)} · розписав ${doc.to.join(", ")}`}
      width={680}
      onClose={onClose}
      footer={
        <>
          <button className="btn2" onClick={onClose}>
            Зберегти
          </button>
          <button className="btn1" disabled={!summary.trim()} title={summary.trim() ? undefined : "Спершу заповніть стислий зміст"} onClick={onClose}>
            Виконано
          </button>
        </>
      }
    >
      {grid(
        <>
          {doc.summary
            ? field("Стислий зміст", <div style={{ fontWeight: 400, fontSize: 15, color: "var(--ink)" }}>{doc.summary}</div>, true)
            : field("Стислий зміст", <input className="input" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Рапорт 1 управління — зміни до штату" />, true)}
          {field("Гриф", sel(["— не вказано —", "Без грифу", "ДСК"], doc.grif ?? undefined))}
          {field("№ примірника", <input className="input" placeholder="1" />)}
          {field("Аркушів", <input className="input" placeholder="3" />)}
          {field("№ справи", sel(["— ще не долучено —", "02-11 Листування з Міноборони", "02-14 Облік майна"]))}
          {field(
            "Результат виконання",
            <select className="sel full" value={result} onChange={(e) => setResult(e.target.value)}>
              {["Відпрацьовано", "Враховано в роботі", "Створено документ"].map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>,
            true,
          )}
          {result === "Створено документ" &&
            field(
              "Підготовлений документ",
              <div style={{ display: "flex", gap: 8 }}>
                {sel(["13/482 від 16.12 — Довідка щодо обліку", "13/479 від 12.12 — Рапорт про чергування"])}
                <button type="button" className="btn2" style={{ whiteSpace: "nowrap" }}>
                  + Створити підготовлений
                </button>
              </div>,
              true,
            )}
        </>,
      )}
      {!summary.trim() && <p style={{ color: "var(--warn)", fontSize: 13, marginTop: 14 }}>«Виконано» стане доступним, коли заповните стислий зміст.</p>}
    </Modal>
  );
}
