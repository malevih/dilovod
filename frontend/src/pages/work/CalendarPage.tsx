/* «Календар» (redesign.md, rule 11; what is on a day: stages4-7.md, rules 4–8): the month, the
   week, one day. A click on a day folds the month and opens the day as a table under it. */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { api, type Doc, type User } from "../../api";
import { ListTable, NothingFound, useList } from "../../components/DataTable";
import { Over } from "../../components/Over";
import { DocCard, Problem } from "../../components/DocCard";
import { PeopleFilter } from "../../components/PeopleFilter";
import { docColumns, docText, rowClass, useOpenDoc } from "../../components/doc";
import { useFresh, useNewest, useOffice } from "../../components/hooks";
import { Icon, Left, Right, SearchBox, Seg } from "../../components/ui";
import { addDays, dateOf, docNo, documentsCount, dueOf, isoOf, longDay, look, lookOrder, todayIso, type Look } from "../../lib";
import { Page } from "./Page";

const HEAD = 36; // the names of the days
const MIN_CELL = 44;
const SMALL_CELL = 84; // lower than this, a day shows only its number and count
const DAY_ROOM = 200; // the table under the month keeps at least this
type View = "month" | "week" | "day";
const VIEWS: { value: View; label: string }[] = [
  { value: "month", label: "Місяць" },
  { value: "week", label: "Тиждень" },
  { value: "day", label: "День" },
];
const HERE: Record<View, string> = { month: "Цей місяць", week: "Цей тиждень", day: "Сьогодні" };
const WEEK = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];
const mondayOf = (iso: string) => addDays(iso, -((dateOf(iso).getDay() + 6) % 7));
const firstOf = (iso: string) => `${iso.slice(0, 7)}-01`;
const days = (start: string, n: number) => Array.from({ length: n }, (_, i) => addDays(start, i));
const monthName = new Intl.DateTimeFormat("uk-UA", { month: "long" });
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
const dayMonth = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long" });
/** «4 – 10 січня», «28 грудня – 3 січня». */
const weekTitle = (monday: string) => {
  const sunday = addDays(monday, 6);
  const from = monday.slice(5, 7) === sunday.slice(5, 7) ? String(Number(monday.slice(8))) : dayMonth.format(dateOf(monday));
  return `${from} – ${dayMonth.format(dateOf(sunday))}`;
};
const kindOf = (d: Doc): Look | "urgent" => (d.urgent ? "urgent" : look(d).kind);
const byImportance = (a: Doc, b: Doc) => lookOrder(a) - lookOrder(b) || a.id - b.id;
const columns = [docColumns.number, docColumns.summary, docColumns.who, docColumns.state];

/** The dates a view shows. */
function rangeOf(view: View, at: string): string[] {
  if (view === "day") return [at];
  if (view === "week") return days(mondayOf(at), 7);
  const out = days(mondayOf(firstOf(at)), 42);
  const next = isoOf(new Date(Number(at.slice(0, 4)), Number(at.slice(5, 7)), 1));
  while (out[out.length - 7] >= next) out.length -= 7; // the last weeks may be all of the next month
  return out;
}

const Event = ({ d }: { d: Doc }) => (
  <span className={`event ${kindOf(d)}`}>
    <b>{docNo(d.number)}</b>
    <span>{d.summary || "без змісту"}</span>
    <small>{d.executor?.name ?? "без вик."}</small>
  </span>
);

export default function CalendarPage({ user }: { user: User }) {
  const { people, items } = useOffice();
  const [view, setView] = useState<View>("month");
  const [at, setAt] = useState(todayIso());
  const [day, setDay] = useState<string | null>(null); // the day open under the month
  const [who, setWho] = useState<number[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [failed, setFailed] = useState("");
  const card = useOpenDoc();
  const today = todayIso();
  const range = useMemo(() => rangeOf(view, at), [view, at]);
  const start = range[0];
  const end = range[range.length - 1];
  const newest = useNewest();
  const load = useCallback(() => newest(api.calendar(start, end), (d) => (setDocs(d), setFailed("")), setFailed), [start, end, newest]);
  useEffect(() => void load(), [load]);
  useFresh(load, false);

  const byDay = useMemo(() => {
    const map = new Map<string, Doc[]>();
    for (const d of docs) {
      if (who.length && !who.includes(d.executor?.id ?? 0)) continue;
      map.set(dueOf(d), [...(map.get(dueOf(d)) ?? []), d]);
    }
    map.forEach((list) => list.sort(byImportance));
    return map;
  }, [docs, who]);
  const on = (iso: string) => byDay.get(iso) ?? [];

  const move = (n: number) => {
    setDay(null);
    if (view === "month") setAt(isoOf(new Date(Number(at.slice(0, 4)), Number(at.slice(5, 7)) - 1 + n, 1)));
    else setAt(addDays(at, n * (view === "week" ? 7 : 1)));
  };
  const change = (next: View) => {
    // from the month: to the open day, or to today when this is its month
    if (view === "month" && next !== "month") setAt(day ?? (firstOf(at) === firstOf(today) ? today : firstOf(at)));
    setView(next);
    setDay(null);
  };
  const here = view === "month" ? firstOf(at) === firstOf(today) : view === "week" ? mondayOf(at) === mondayOf(today) : at === today;
  const title = {
    month: `${capital(monthName.format(dateOf(at)))} ${at.slice(0, 4)}`,
    week: weekTitle(mondayOf(at)),
    day: capital(longDay(at)),
  }[view];
  const shownDay = view === "day" ? at : view === "month" ? day : null;
  const weeks = range.length / 7;
  // the day under the month: the line between them is dragged (first-trial.md, rule 6)
  const month = useRef<HTMLElement>(null);
  const [tall, setTall] = useState<number | null>(null);
  const cell = ((tall ?? 0) - HEAD) / weeks;
  const small = day !== null && cell < SMALL_CELL;
  const fit = day ? Math.max(1, Math.floor((cell - 44) / 32)) : weeks > 5 ? 2 : 3;
  const stretch = (to: number) => {
    const room = month.current!.parentElement!.getBoundingClientRect().bottom - month.current!.getBoundingClientRect().top;
    if (to > room - 90) setDay(null); // dragged to the bottom: the day is closed
    else setTall(Math.min(Math.max(to, HEAD + weeks * MIN_CELL), room - DAY_ROOM));
  };
  useEffect(() => {
    if (!day) return;
    // Esc closes the day, unless something over the page takes it
    const esc = (e: globalThis.KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && !document.querySelector('[role="dialog"], [role="alertdialog"], .finder') && setDay(null);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [day]);
  return (
    <Page
      title={title}
      name="Календар"
      tools={
        <>
          {user.role !== "user" && (
            <PeopleFilter people={people} value={who} onChange={setWho} all={user.role === "chief" ? "Увесь відділ" : "Усі люди"} />
          )}
          <Seg label="Вигляд" value={view} onChange={change} options={VIEWS} />
          <button type="button" className="btn2 square" onClick={() => move(-1)} aria-label="Назад">
            <Left />
          </button>
          <button
            type="button"
            className="btn2"
            style={{ width: 132 }}
            disabled={here}
            onClick={() => {
              setAt(today);
              setDay(null);
            }}
          >
            {HERE[view]}
          </button>
          <button type="button" className="btn2 square" onClick={() => move(1)} aria-label="Далі">
            <Right />
          </button>
        </>
      }
    >
      <Problem text={failed} />
      {view === "month" && (
        <section ref={month} className={day ? "card month small" : "card month"} key={firstOf(at)} style={{ ["--weeks" as string]: weeks, flexBasis: day && tall ? tall : undefined }}>
          <div className="month-week" aria-hidden="true">
            {WEEK.map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div className="month-days">
            {range.map((iso) => {
              const all = on(iso);
              const marks = [...new Set(all.map(kindOf))].filter((k) => k === "urgent" || k === "late" || k === "wait");
              return (
                <button
                  type="button"
                  key={iso}
                  className={[iso.slice(0, 7) === at.slice(0, 7) ? "" : "out", iso === today ? "today" : "", iso === day ? "on" : ""].join(" ").trim() || undefined}
                  aria-pressed={iso === day}
                  aria-label={`${dayMonth.format(dateOf(iso))}: ${documentsCount(all.length)}`}
                  onClick={() => setDay(iso === day ? null : iso)}
                >
                  <span className="day-top">
                    <b className="num">{Number(iso.slice(8))}</b>
                    {small && marks.map((k) => <i key={k} className={k} />)}
                    {small ? all.length > 0 && <small className="num">{all.length}</small> : all.length > fit && <small className="num">ще {all.length - fit}</small>}
                  </span>
                  {!small && all.slice(0, fit).map((d) => <Event key={d.id} d={d} />)}
                </button>
              );
            })}
          </div>
        </section>
      )}
      {view === "week" && (
        <section className="week" key={mondayOf(at)}>
          {range.map((iso, i) => {
            const all = on(iso);
            return (
              <div key={iso} className={iso === today ? "card today" : "card"}>
                <button
                  type="button"
                  className="week-day"
                  onClick={() => {
                    setAt(iso);
                    setView("day");
                  }}
                >
                  <span className="muted">{WEEK[i]}</span>
                  <b className="num">{Number(iso.slice(8))}</b>
                  <small className="muted num">{all.length || ""}</small>
                </button>
                <ul>
                  {all.slice(0, 20).map((d) => (
                    <li key={d.id}>
                      <button type="button" onClick={() => void card.open(d)}>
                        <Event d={d} />
                      </button>
                    </li>
                  ))}
                </ul>
                {all.length > 20 && (
                  <button
                    type="button"
                    className="board-all"
                    onClick={() => {
                      setAt(iso);
                      setView("day");
                    }}
                  >
                    ще {all.length - 20}
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}
      {view === "month" && day && <Splitter onMove={stretch} />}
      {shownDay && <Day key={shownDay} iso={shownDay} docs={on(shownDay)} opened={card.doc?.id ?? null} onOpen={card.open} onClose={view === "month" ? () => setDay(null) : undefined} />}
      {card.doc && (
        <Over label="Документ" onClose={card.close}>
          <DocCard
            doc={card.doc}
            user={user}
            people={people}
            items={items}
            onClose={card.close}
            onDirty={card.setDirty}
            onChanged={(d) => {
              card.settle(d);
              void load();
            }}
          />
        </Over>
      )}
    </Page>
  );
}

/** The line between the month and the day: dragged, or ↑↓. */
function Splitter({ onMove }: { onMove: (height: number) => void }) {
  const from = useRef<{ y: number; height: number } | null>(null);
  const height = (el: Element) => el.previousElementSibling!.getBoundingClientRect().height;
  return (
    <div
      className="splitter"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Висота календаря"
      tabIndex={0}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { y: e.clientY, height: height(e.currentTarget) };
      }}
      onPointerMove={(e) => from.current && onMove(from.current.height + e.clientY - from.current.y)}
      onPointerUp={() => (from.current = null)}
      onPointerCancel={() => (from.current = null)}
      onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        onMove(height(e.currentTarget) + (e.key === "ArrowDown" ? 40 : -40));
      }}
    >
      <i aria-hidden="true" />
    </div>
  );
}

function Day({ iso, docs, opened, onOpen, onClose }: { iso: string; docs: Doc[]; opened: number | null; onOpen: (d: Doc) => void; onClose?: () => void }) {
  const [state, setState] = useState<Look | "urgent" | "">("");
  const rows = useMemo(() => (state === "urgent" ? docs.filter((d) => d.urgent && d.state !== "closed") : state ? docs.filter((d) => look(d).kind === state) : docs), [docs, state]);
  const list = useList(rows, columns, { key: "state", dir: 1 }, docText);
  return (
    <section className={onClose ? "card fill day under" : "card fill day"} aria-label={`Строки на ${longDay(iso)}`}>
      <header>
        <h2>{onClose ? capital(longDay(iso)) : "Строки"}</h2>
        <span className="muted">{documentsCount(docs.length)}</span>
        <span className="spacer" />
        <SearchBox value={list.q} onChange={list.setQ} placeholder="№, зміст або прізвище" label="Пошук документа" width={380} />
        <select
          aria-label="Стан"
          value={state}
          onChange={(e) => {
            setState(e.target.value as Look | "urgent" | "");
            list.resetPage();
          }}
        >
          <option value="">Усі стани</option>
          <option value="urgent">Термінові</option>
          <option value="wait">Без виконавця</option>
          <option value="late">Прострочено</option>
          <option value="work">В роботі</option>
          <option value="review">На перевірці</option>
        </select>
        {onClose && (
          <button type="button" className="x" onClick={onClose} aria-label="Згорнути день">
            <Icon name="x" size={16} />
          </button>
        )}
      </header>
      <ListTable rows={list.shown} columns={columns} rowKey={(d) => d.id} sort={list.sort} onRow={onOpen} rowClass={rowClass(opened)} empty={list.q ? <NothingFound q={list.q} onClear={() => list.setQ("")} /> : <b>Строків немає</b>} />
      {list.long && list.pager}
    </section>
  );
}
