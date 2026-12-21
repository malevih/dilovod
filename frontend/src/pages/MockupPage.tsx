/* Макет екранів документообігу на вигаданих даних (PLAN.md, етапи 3–5): щоб побачити таблиці,
   кольори строків і вікно «Додати» до того, як є бекенд. Нічого не зберігає. */
import { useEffect, useMemo, useState } from "react";
import { compare, Modal, SearchBox, SortHeader, useSort } from "../components/ui";

const TODAY = new Date("2026-12-21");
const RED_DAYS = 5; // поріг червоного (налаштування адміна)

type Doc = {
  no: string;
  date: string;
  grif: string;
  kind: string;
  source: string;
  summary: string;
  deadline: string;
  chiefs: string[]; // перший — головний
  executor: string | null;
  doneAt: string | null;
  review: "open" | "done" | "approved";
  caseNo: string | null;
  caseOwner: string | null;
};

const DOCS: Doc[] = [
  { no: "1245", date: "2026-12-19", grif: "ДСК", kind: "Рапорт", source: "1 управління", summary: "зміни до штату", deadline: "2027-01-18", chiefs: ["Мельник А."], executor: null, doneAt: null, review: "open", caseNo: null, caseOwner: null },
  { no: "1238", date: "2026-12-15", grif: "Без грифу", kind: "Лист", source: "Кабінет Міністрів України", summary: "щодо звітності за 2026 рік", deadline: "2026-12-24", chiefs: ["Мельник А.", "Ткаченко О."], executor: "Шевченко А.", doneAt: null, review: "open", caseNo: null, caseOwner: null },
  { no: "1201", date: "2026-12-01", grif: "ДСК", kind: "Наказ", source: "5 управління", summary: "про чергування у святкові дні", deadline: "2026-12-18", chiefs: ["Ткаченко О."], executor: "Бондар І.", doneAt: null, review: "open", caseNo: null, caseOwner: null },
  { no: "1199", date: "2026-11-28", grif: "Без грифу", kind: "Рапорт", source: "2 управління", summary: "закупівля паперу", deadline: "2027-01-10", chiefs: ["Мельник А."], executor: "Шевченко А.", doneAt: null, review: "open", caseNo: null, caseOwner: null },
  { no: "1187", date: "2026-11-20", grif: "ДСК", kind: "Доповідна записка", source: "11 управління", summary: "стан обліку майна", deadline: "2026-12-20", chiefs: ["Ткаченко О."], executor: "Коваль Д.", doneAt: "2026-12-16", review: "done", caseNo: "02-14", caseOwner: "Лисенко Т." },
  { no: "1150", date: "2026-11-05", grif: "Без грифу", kind: "Лист", source: "Міністерство оборони", summary: "запит інформації", deadline: "2026-12-05", chiefs: ["Мельник А."], executor: "Бондар І.", doneAt: "2026-12-03", review: "approved", caseNo: "02-11", caseOwner: "Лисенко Т." },
];

type Tone = { label: string; fg: string; bg: string; order: number };

/** Колір рахується сам із того, що вже є (docs/domain.md, «Строки і кольори»). */
function tone(d: Doc): Tone {
  if (d.review === "approved") return { label: "Закрито", fg: "#475467", bg: "var(--none-bg)", order: 6 };
  if (d.review === "done") return { label: "На перевірці", fg: "var(--man)", bg: "var(--man-bg)", order: 5 };
  if (!d.executor) return { label: "Без виконавця", fg: "var(--warn)", bg: "var(--warn-bg)", order: 1 };
  const left = days(d.deadline);
  if (left < 0) return { label: `Прострочено на ${-left} дн.`, fg: "#fff", bg: "var(--err)", order: 0 };
  if (left <= RED_DAYS) return { label: `Горить: ${left} дн.`, fg: "var(--err)", bg: "var(--err-bg)", order: 2 };
  return { label: "В роботі", fg: "var(--blue)", bg: "var(--blue-bg)", order: 3 };
}

const days = (iso: string) => Math.round((new Date(iso).getTime() - TODAY.getTime()) / 86_400_000);
const dmy = (iso: string) => iso.split("-").reverse().join(".");

/** «за 4 дні до строку» / «прострочено на 2» для виконаних. */
function doneNote(d: Doc): string | null {
  if (!d.doneAt) return null;
  const ahead = Math.round((new Date(d.deadline).getTime() - new Date(d.doneAt).getTime()) / 86_400_000);
  return ahead >= 0 ? `виконано ${dmy(d.doneAt)}, за ${ahead} дн. до строку` : `виконано ${dmy(d.doneAt)}, із запізненням ${-ahead} дн.`;
}

function Pill({ t }: { t: Tone }) {
  return (
    <span className="pill" style={{ color: t.fg, background: t.bg }}>
      {t.label}
    </span>
  );
}

type View = "lead" | "mine" | "cases";
type Key = "no" | "deadline" | "state";

export default function MockupPage() {
  const [view, setView] = useState<View>("lead");
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const sort = useSort<Key>("state", 1);
  useEffect(() => {
    document.title = "Макет — dilovod";
  }, []);

  const rows = useMemo(() => {
    const text = q.trim().toLowerCase();
    const key: Record<Key, (d: Doc) => string | number> = { no: (d) => d.no, deadline: (d) => d.deadline, state: (d) => tone(d).order };
    return DOCS.filter((d) => !text || `${d.no} ${d.kind} ${d.source} ${d.summary}`.toLowerCase().includes(text))
      .filter((d) => view !== "mine" || d.executor === "Шевченко А.")
      .sort((a, b) => compare(key[sort.key](a), key[sort.key](b)) * sort.dir);
  }, [q, sort.key, sort.dir, view]);

  return (
    <>
      <header className="topbar with-tabs">
        <div>
          <div className="eyebrow">Макет на вигаданих даних · сьогодні {dmy("2026-12-21")}</div>
          <h1 id="page-title" tabIndex={-1}>
            Документи
          </h1>
        </div>
        <span className="spacer" />
        <button className="btn1" onClick={() => setAdding(true)}>
          + Додати
        </button>
        <nav className="tabs" aria-label="Вигляд">
          {(
            [
              ["lead", "Керівництво"],
              ["mine", "Мої документи (Шевченко А.)"],
              ["cases", "Справи"],
            ] as [View, string][]
          ).map(([id, label]) => (
            <a key={id} href="#" className={view === id ? "active" : ""} onClick={(e) => (e.preventDefault(), setView(id))}>
              {label}
            </a>
          ))}
        </nav>
      </header>
      <div className="content">
        {view !== "cases" && (
          <section className="card" style={{ overflow: "hidden" }}>
            <div className="card-head">
              <h2>{view === "lead" ? "Усі документи, які я бачу" : "Розписано на мене"}</h2>
              <SearchBox value={q} onChange={setQ} placeholder="№, вид, звідки, зміст" label="Пошук документа" width={300} />
            </div>
            <table className="tbl">
              <thead>
                <tr>
                  <SortHeader label="Вх. № / дата" active={sort.key === "no"} dir={sort.dir} onClick={() => sort.toggle("no")} />
                  {view === "lead" && <th>Гриф</th>}
                  <th>Стислий зміст</th>
                  <SortHeader label="Строк" active={sort.key === "deadline"} dir={sort.dir} onClick={() => sort.toggle("deadline")} />
                  {view === "lead" && <th>Начальник → виконавець</th>}
                  <th>Справа</th>
                  <SortHeader label="Стан" active={sort.key === "state"} dir={sort.dir} onClick={() => sort.toggle("state")} />
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.no}>
                    <td>
                      <b>{d.no}</b>
                      <div style={{ color: "var(--muted)", fontSize: 13 }}>{dmy(d.date)}</div>
                    </td>
                    {view === "lead" && <td>{d.grif}</td>}
                    <td>
                      {d.kind} {d.source} — {d.summary}
                      {doneNote(d) && <div style={{ color: "var(--muted)", fontSize: 13 }}>{doneNote(d)}</div>}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>{dmy(d.deadline)}</td>
                    {view === "lead" && (
                      <td>
                        <b>{d.chiefs[0]}</b>
                        {d.chiefs.length > 1 && <span style={{ color: "var(--muted)" }}> + {d.chiefs.slice(1).join(", ")}</span>}
                        <div>{d.executor ? `→ ${d.executor}` : <span style={{ color: "var(--muted)" }}>→ не призначено</span>}</div>
                      </td>
                    )}
                    <td title={d.caseOwner ? `Відповідальний за справу: ${d.caseOwner}` : undefined}>{d.caseNo ?? "—"}</td>
                    <td>
                      <Pill t={tone(d)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        {view === "lead" && (
          <section className="card" style={{ padding: "14px 20px", display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
            <b style={{ marginRight: 6 }}>Кольори:</b>
            {[DOCS[0], DOCS[3], DOCS[1], DOCS[2], DOCS[4], DOCS[5]].map((d) => (
              <Pill key={d.no} t={tone(d)} />
            ))}
            <span style={{ color: "var(--muted)", fontSize: 13 }}>червоний — {RED_DAYS} днів або менше до строку</span>
          </section>
        )}
        {view === "cases" && <Cases />}
      </div>
      {adding && <AddDialog onClose={() => setAdding(false)} />}
    </>
  );
}

function Cases() {
  return (
    <section className="card" style={{ overflow: "hidden" }}>
      <div className="card-head">
        <h2>Справа 02-14 «Облік майна» · відповідальна Лисенко Т.</h2>
        <span style={{ color: "var(--muted)" }}>Гриф: ДСК · аркушів: 214 (рахується)</span>
      </div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Документ</th>
            <th>Долучив</th>
            <th>Том</th>
            <th>Аркуші</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <b>1187</b> Доповідна записка 11 управління — стан обліку майна
            </td>
            <td>
              Коваль Д.<div style={{ color: "var(--muted)", fontSize: 13 }}>16.12.2026</div>
            </td>
            <td colSpan={2}>
              <span className="pill warn">Чекає тому й аркушів</span>
            </td>
          </tr>
          <tr>
            <td>
              <b>1102</b> Лист 2 управління — інвентаризація
            </td>
            <td>
              Бондар І.<div style={{ color: "var(--muted)", fontSize: 13 }}>02.12.2026</div>
            </td>
            <td>2</td>
            <td>
              201–214<div style={{ color: "var(--muted)", fontSize: 13 }}>Лисенко Т., 03.12.2026</div>
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

function AddDialog({ onClose }: { onClose: () => void }) {
  const [type, setType] = useState<"in" | "prep">("in");
  const field = (label: string, el: React.ReactNode, wide = false) => (
    <label className="field" style={wide ? { gridColumn: "1 / -1" } : undefined}>
      <span>{label}</span>
      {el}
    </label>
  );
  const sel = (options: string[]) => (
    <select className="sel full" defaultValue={options[0]}>
      {options.map((o) => (
        <option key={o}>{o}</option>
      ))}
    </select>
  );
  return (
    <Modal
      title="Додати документ"
      width={720}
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
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        {type === "in" ? field("Вхідний №", <input className="input" placeholder="1246" />) : field("Номер", <input className="input" defaultValue="13/" />)}
        {field("Дата", <input className="input" type="date" defaultValue="2026-12-21" />)}
        {field("Гриф", sel(["Без грифу", "ДСК"]))}
        {field("Вид", sel(["Рапорт", "Лист", "Наказ", "Доповідна записка"]))}
        {type === "in" && field("Звідки", sel(["1 управління", "2 управління", "11 управління", "Кабінет Міністрів України"]))}
        {type === "in" && field("Строк", <input className="input" type="date" defaultValue="2027-01-20" />)}
        {field("Стислий зміст (необов'язково)", <input className="input" placeholder="зміни до штату" />, true)}
        {field("№ примірника", <input className="input" placeholder="1" />)}
        {field("Аркушів основного", <input className="input" placeholder="3" />)}
        {type === "in" && field("Резолюція", sel(["До виконання", "Доповісти", "Врахувати в роботі", "Підготувати пропозиції"]), true)}
        {type === "in" && field("Начальники (перший — головний)", <input className="input" placeholder="Почніть вводити прізвище…" defaultValue="Мельник А., Ткаченко О." />, true)}
        {type === "prep" && field("Мій начальник", sel(["Мельник А.", "Ткаченко О."]), true)}
      </div>
      <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 14 }}>+ Додати додаток (№, гриф, № примірника, аркуші)</p>
    </Modal>
  );
}
