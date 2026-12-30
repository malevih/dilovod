/* «Статистика» (docs/contracts/stages4-7.md, rules 9–12): who got what and did it in time, which
   results; the same as an Excel file. The server counts every document of the period. */
import { useEffect, useState } from "react";
import { api, type Stats } from "../api";
import { DataTable } from "../components/DataTable";
import { DateField } from "../components/form";
import { Loading } from "../components/ui";
import { message, periodOf, todayIso, type Period } from "../lib";

const PERIODS: [Period | "own", string][] = [
  ["week", "Цей тиждень"],
  ["month", "Цей місяць"],
  ["quarter", "Цей квартал"],
  ["year", "Цей рік"],
  ["own", "Свої дати"],
];

export default function StatsPage() {
  const [period, setPeriod] = useState<Period | "own">("month");
  const [own, setOwn] = useState(() => periodOf("month", todayIso()));
  const [start, end] = period === "own" ? own : periodOf(period, todayIso());
  const [stats, setStats] = useState<Stats | null>(null);
  const [failed, setFailed] = useState("");
  useEffect(() => {
    document.title = "Статистика — Діловод";
  }, []);
  useEffect(() => {
    if (!start || !end) return;
    let live = true;
    api.stats(start, end).then(
      (s) => live && (setStats(s), setFailed("")),
      (e) => live && setFailed(message(e)),
    );
    return () => {
      live = false;
    };
  }, [start, end]);
  return (
    <>
      <header className="topbar">
        <h1 id="page-title" tabIndex={-1}>
          Статистика
        </h1>
        <span className="spacer" />
        <label className="who-select">
          <span className="muted">Період</span>
          <select value={period} onChange={(e) => setPeriod(e.target.value as Period | "own")}>
            {PERIODS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        {period === "own" && (
          <div className="period-own">
            <DateField label="З" value={own[0]} onChange={(x) => setOwn([x, own[1]])} shortcuts={false} />
            <DateField label="По" value={own[1]} onChange={(x) => setOwn([own[0], x])} min={own[0] || undefined} shortcuts={false} />
          </div>
        )}
        <a className="btn2" href={`/api/stats.xlsx?start=${start}&end=${end}`} download>
          Вивантажити в Excel
        </a>
      </header>
      <div className="content">
        {failed && <p className="error" role="alert">{failed}</p>}
        {!stats ? (
          <Loading />
        ) : (
          <>
            <section className="totals" aria-label="Підсумок">
              <div>
                <b className="num">{stats.incoming}</b> вхідних
              </div>
              <div>
                <b className="num">{stats.prepared}</b> підготовлених
              </div>
              <div>
                <b className="num">{stats.closed}</b> закрито
              </div>
            </section>
            <DataTable
              title="По людях"
              rows={stats.people}
              rowKey={(r) => r.person.id}
              match={(r) => r.person.name}
              placeholder="Прізвище"
              searchLabel="Пошук людини"
              initialSort={{ key: "received", dir: -1 }}
              columns={[
                { key: "who", label: "Хто", render: (r) => r.person.name, sort: (r) => r.person.name },
                { key: "received", label: "Отримав", render: (r) => <span className="num">{r.received}</span>, sort: (r) => r.received },
                { key: "on_time", label: "Вчасно", render: (r) => <span className="num">{r.on_time}</span>, sort: (r) => r.on_time },
                { key: "late", label: "Із запізненням", render: (r) => <span className="num">{r.late}</span>, sort: (r) => r.late },
                {
                  key: "overdue",
                  label: "Прострочено",
                  render: (r) => <span className={`num${r.overdue ? " late-text" : ""}`}>{r.overdue}</span>,
                  sort: (r) => r.overdue,
                  ,
                },
              ]}
              empty="За цей період ніхто нічого не отримав."
            />
            <DataTable
              title="По результатах"
              rows={stats.results}
              rowKey={(r) => r.name}
              match={(r) => r.name}
              placeholder="Результат"
              searchLabel="Пошук результату"
              initialSort={{ key: "count", dir: -1 }}
              columns={[
                { key: "name", label: "Результат", render: (r) => r.name, sort: (r) => r.name },
                { key: "count", label: "Закрито", render: (r) => <span className="num">{r.count}</span>, sort: (r) => r.count },
              ]}
              empty="За цей період нічого не закрито."
            />
          </>
        )}
      </div>
    </>
  );
}
