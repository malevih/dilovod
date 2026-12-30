/* «Календар» (docs/contracts/stages4-7.md, rules 4–8): the month, each day with what is due on it;
   a click on a day lists them on the right, a click on a document opens its card. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Doc, type PersonPick, type User } from "../api";
import { MonthGrid } from "../components/MonthGrid";
import { addDays, dayMarks, dmy, docNo, dueOf, isoOf, lateDoc as late, message, todayIso } from "../lib";
import { Urgent } from "../components/ui";

const firstOf = (iso: string) => `${iso.slice(0, 7)}-01`;

export function CalendarView({ user, people, onOpen, stamp }: { user: User; people: PersonPick[]; onOpen: (d: Doc) => void; stamp: number }) {
  const [month, setMonth] = useState(firstOf(todayIso()));
  const [day, setDay] = useState(todayIso());
  const [who, setWho] = useState<number | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [failed, setFailed] = useState("");
  const load = useCallback(async () => {
    // the grid shows the edges of the next and the last month too
    const end = isoOf(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
    try {
      setDocs(await api.calendar(addDays(month, -7), addDays(end, 14)));
      setFailed("");
    } catch (e) {
      setFailed(message(e));
    }
  }, [month]);
  useEffect(() => {
    load();
  }, [load, stamp]);
  const shown = useMemo(() => (who ? docs.filter((d) => d.executor?.id === who) : docs), [docs, who]);
  const counts = useMemo(() => shown.reduce<Record<string, number>>((c, d) => ({ ...c, [dueOf(d)]: (c[dueOf(d)] ?? 0) + 1 }), {}), [shown]);
  const ofDay = shown.filter((d) => dueOf(d) === day).sort((a, b) => Number(b.urgent) - Number(a.urgent));
  const chooser = user.role !== "user";
  return (
    <div className="calendar-page">
      <section className="card calendar-month">
        <div className="calendar-tools">
          <button
            type="button"
            className="btn2 small"
            onClick={() => {
              setMonth(firstOf(todayIso()));
              setDay(todayIso());
            }}
          >
            Сьогодні
          </button>
          {chooser && (
            <label className="who-select">
              <span className="muted">Хто</span>
              <select value={who ?? ""} onChange={(e) => setWho(e.target.value ? Number(e.target.value) : null)}>
                <option value="">усі</option>
                {people
                  .filter((p) => p.role !== "superchief")
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </div>
        <div className="calendar-big">
          <MonthGrid selected={day} onSelect={setDay} month={month} onMonthChange={setMonth} marks={dayMarks(shown)} counts={counts} />
        </div>
        {failed && <p className="error" role="alert">{failed}</p>}
      </section>
      <section className="card calendar-day" aria-live="polite">
        <h2>
          {dmy(day)}
          <span className="muted"> · {ofDay.length ? `строк у ${ofDay.length}` : "строків немає"}</span>
        </h2>
        <ul key={day}>
          {ofDay.map((d) => (
            <li key={d.id}>
              <button type="button" className={`day-doc${late(d) ? " late" : ""}`} onClick={() => onOpen(d)}>
                <span className="docno">
                  {docNo(d.number)}
                  {d.urgent && <Urgent />}
                </span>
                <span className="cut">{d.summary || "стислий зміст ще не заповнено"}</span>
                <span className="muted">
                  {d.executor?.name ?? <span className="state wait">Без виконавця</span>} · {d.state_label}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
