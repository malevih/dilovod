/* «Реєстр» (redesign.md, rules 6–8): every document the person sees, as a list, a board or by
   people. What is chosen is in the address: it stays on reload and on «Назад». */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, documentsFile, type Doc, type DocFilter, type DocPage, type DocTab, type Load, type User } from "../../api";
import { ListTable, NothingFound, useList, type Column } from "../../components/DataTable";
import { Over } from "../../components/Over";
import { DocCard, OVERSEER, Problem } from "../../components/DocCard";
import { PeopleFilter } from "../../components/PeopleFilter";
import { flyFrom, placesOf } from "../../components/motion";
import { docColumns, Due, rowClass, useOpenDoc } from "../../components/doc";
import { useFresh, useNewest, useOffice } from "../../components/hooks";
import { Loading, Pager, SearchBox, Seg, Strip, Urgent } from "../../components/ui";
import { docNo, holder, periodOf, todayIso } from "../../lib";
import { NewPrepared } from "./NewPrepared";
import { Page } from "./Page";
import { usePagedDocs } from "./usePagedDocs";

type View = "list" | "board" | "people";
const STATES: [DocTab, string, string][] = [
  ["unassigned", "Без виконавця", "wait"],
  ["late", "Прострочено", "late"],
  ["work", "В роботі", "work"],
  ["review", "На перевірці", "review"],
  ["closed", "Закрито", "closed"],
];
const ICONS: Record<View, string> = {
  list: "M3 6h18M3 12h18M3 18h18",
  board: "M3 4.500h4v16H3zM10 4.500h4v10h-4zM17 4.500h4v13h-4z",
  people: "M8.500 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2 20c0-3.500 2.500-6 6.500-6s6.500 2.500 6.500 6M16 4.200a3.500 3.500 0 0 1 0 6.600M18 14.300c2.300.8 3.700 2.900 3.700 5.700",
};
const ViewIcon = ({ v }: { v: View }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.800" aria-hidden="true">
    <path d={ICONS[v]} />
  </svg>
);
/** The справа, and where in it the paper is (first-trial.md, rule 4). */
const InCase = ({ d }: { d: Doc }) =>
  d.filing ? (
    <span className="cut num">
      {d.filing.case_number}
      <span className="muted">{d.filing.volume ? ` · том ${d.filing.volume}${d.filing.sheets ? ` · арк. ${d.filing.sheets}` : ""}` : " · без тому"}</span>
    </span>
  ) : (
    <span className="muted">—</span>
  );
type Time = "" | "month" | "last" | "year";
function timeOf(t: string | null): { start?: string; end?: string } {
  if (t === "month" || t === "year") {
    const [start, end] = periodOf(t, todayIso());
    return { start, end };
  }
  if (t === "last") {
    const now = new Date();
    const [start, end] = periodOf("month", `${now.getMonth() ? now.getFullYear() : now.getFullYear() - 1}-${String(now.getMonth() || 12).padStart(2, "0")}-01`);
    return { start, end };
  }
  return {};
}

export default function Registry({ user }: { user: User }) {
  const { people, items } = useOffice();
  const [params, setParams] = useSearchParams();
  const put = (change: Record<string, string>) =>
    setParams(
      (now) => {
        const next = new URLSearchParams(now);
        for (const [k, v] of Object.entries(change)) if (v) next.set(k, v);
        else next.delete(k);
        return next;
      },
      { replace: true },
    );
  const chief = user.role === "chief" || OVERSEER(user);
  const asked = params.get("view");
  const view: View = asked === "board" || (asked === "people" && chief) ? asked : "list";
  const kind = params.get("kind") === "prepared" ? "prepared" : params.get("kind") === "all" ? undefined : "incoming";
  const tab: DocTab = kind === "prepared" ? "all" : (STATES.find(([id]) => id === params.get("tab"))?.[0] ?? "all");
  const time = (params.get("time") ?? "") as Time;
  const who = (params.get("who") ?? "").split(",").map(Number).filter(Boolean);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const period = timeOf(time);
  const base: DocFilter = { kind, q, who, ...period };
  const list = usePagedDocs({ ...base, tab }, { key: "state", dir: 1 }, view === "list");
  const card = useOpenDoc();
  const [stamp, setStamp] = useState(0);

  // «?doc=» — from the bell: the card opens, whatever the list shows
  const wanted = Number(params.get("doc")) || null;
  const [failed, setFailed] = useState("");
  useEffect(() => {
    if (!wanted) return;
    api.document(wanted).then(
      (d) => void card.open(d),
      () => setFailed("Цього документа вже немає або ви його не бачите."),
    );
    put({ doc: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);

  const rows = list.data?.rows ?? [];
  const at = rows.findIndex((d) => d.id === card.doc?.id);
  const small = card.doc !== null && view === "list";
  const server = <C extends Column<Doc>>(c: C): Column<Doc> => ({ ...c, sort: true });
  const columns: Column<Doc>[] = [
    server(docColumns.number),
    ...(kind === "prepared" ? [{ key: "date", label: "Дата", width: 130, sort: true as const, render: (d: Doc) => <span className="num">{d.doc_date.split("-").reverse().join(".")}</span> }] : []),
    server(docColumns.summary),
    { ...server(docColumns.who), label: kind === "prepared" ? "Автор" : "Виконавець" },
    ...(small || kind === "prepared" ? [] : [{ key: "now", label: "Зараз у", width: 170, render: (d: Doc) => <span className="cut">{holder(d)}</span> }]),
    ...(kind === "prepared" ? [] : [server(docColumns.due)]),
    ...(small ? [] : [{ key: "case", label: "Справа", width: 236, sort: true as const, render: (d: Doc) => <InCase d={d} /> }]),
    server(docColumns.state),
  ];
  const beside = card.doc && (
    <DocCard
      doc={card.doc}
      user={user}
      people={people}
      items={items}
      onClose={card.close}
      onDirty={card.setDirty}
      onChanged={(d) => {
        (view === "board" ? card.settle : card.refresh)(d);
        void list.load();
        setStamp((n) => n + 1);
      }}
      place={view === "list" ? { at, of: rows.length, go: (step) => card.open(rows[at + step]) } : undefined}
    />
  );
  return (
    <Page
      title="Реєстр"
      beside={
        <Seg
          label="Вигляд"
          value={view}
          onChange={async (v) => {
            if (await card.close()) put({ view: v === "list" ? "" : v });
          }}
          options={(chief ? (["list", "board", "people"] as const) : (["list", "board"] as const)).map((v) => ({ value: v, label: <ViewIcon v={v} />, title: { list: "Список", board: "Дошка", people: "Люди" }[v] }))}
        />
      }
      tools={
        <>
          <SearchBox value={q} onChange={setQ} placeholder={view === "people" ? "Прізвище" : "№, зміст, справа або прізвище"} label="Пошук" width={400} />
          {view !== "people" && (
            <select aria-label="Вид" value={kind ?? "all"} onChange={(e) => put({ kind: e.target.value === "incoming" ? "" : e.target.value, tab: "" })}>
              <option value="incoming">Вхідні</option>
              <option value="prepared">Підготовлені</option>
              <option value="all">Усі види</option>
            </select>
          )}
          <select aria-label="Період" value={time} onChange={(e) => put({ time: e.target.value })}>
            <option value="">За весь час</option>
            <option value="month">Цей місяць</option>
            <option value="last">Минулий місяць</option>
            <option value="year">Цей рік</option>
          </select>
          {view !== "people" && (
            <>
              <PeopleFilter people={people} value={who} onChange={(ids) => put({ who: ids.join(",") })} />
              <a className="btn2" href={documentsFile({ ...list.wanted, tab: view === "list" ? tab : "all" })} download title="Вивантажити те, що відфільтровано">
                Excel
              </a>
            </>
          )}
          {(user.role === "chief" || user.role === "user") && (
            <button type="button" className="btn1" onClick={() => setAdding(true)}>
              Новий підготовлений
            </button>
          )}
        </>
      }
    >
      <Problem text={failed || list.failed} />
      {view === "people" && <People q={q} period={period} onPick={(id) => (setQ(""), put({ view: "", who: String(id), tab: "" }))} />}
      {view === "board" && <Board stamp={stamp} base={base} onOpen={card.open} onAll={(t) => put(t === "prepared" ? { view: "", kind: t, tab: "" } : { view: "", tab: t })} />}
      {view === "board" && beside && (
        <Over label="Документ" onClose={card.close}>
          {beside}
        </Over>
      )}
      {view === "list" && (
        <div className="beside">
          <div className="beside-list">
            {!list.data ? (
              !list.failed && <Loading />
            ) : (
              <>
                <Strip
                  value={tab}
                  onChange={(t) => put({ tab: t === "all" ? "" : t })}
                  tabs={[
                    { id: "all" as DocTab, label: kind === "prepared" ? "Усі підготовлені" : "Усі", n: list.data.counts.all },
                    ...(kind === "prepared" ? [] : STATES.map(([id, label]) => ({ id, label, n: list.data?.counts[id] ?? 0, late: id === "late" }))),
                  ]}
                />
                <section className="card fill">
                  <ListTable
                    rows={rows}
                    columns={columns}
                    rowKey={(d) => d.id}
                    sort={list.sort}
                    onRow={card.open}
                    rowClass={rowClass(card.doc?.id ?? null)}
                    empty={q ? <NothingFound q={q} onClear={() => setQ("")} /> : <b>Документів немає</b>}
                  />
                  <Pager total={list.data.counts[tab]} page={list.page} size={list.size} onPage={list.setPage} onSize={list.setSize} />
                </section>
              </>
            )}
          </div>
          {beside}
        </div>
      )}
      {adding && (
        <NewPrepared
          user={user}
          people={people}
          items={items}
          onClose={() => setAdding(false)}
          onMade={(d) => {
            setAdding(false);
            put({ view: "", kind: "prepared", tab: "" });
            void card.open(d);
            void list.load();
          }}
        />
      )}
    </Page>
  );
}

const PREPARED: (typeof STATES)[number] = ["prepared", "Підготовлено", "made"];
const ON_BOARD = 12; // per column; «Показати всі» opens the list on that tab

function Board({ base, stamp, onOpen, onAll }: { base: DocFilter; /** another one: something was changed in the card */ stamp: number; onOpen: (d: Doc) => void; onAll: (t: DocTab) => void }) {
  const [pages, setPages] = useState<[DocTab, string, string, DocPage][] | null>(null);
  const [failed, setFailed] = useState("");
  const newest = useNewest();
  const board = useRef<HTMLDivElement>(null);
  const was = useRef<ReturnType<typeof placesOf> | null>(null);
  const drawn = useRef("");
  const key = JSON.stringify(base);
  const load = useCallback(async () => {
    const filter = JSON.parse(key) as DocFilter;
    const columns = [...(filter.kind === "prepared" ? [] : [STATES[0], STATES[2], STATES[1], STATES[3], STATES[4]]), ...(filter.kind === "incoming" ? [] : [PREPARED])];
    const byDate = (tab: DocTab) => tab === "closed" || tab === "prepared";
    await newest(
      Promise.all(columns.map(([tab]) => api.documents({ ...filter, tab, sort: byDate(tab) ? "date" : "state", desc: byDate(tab) }, 0, ON_BOARD))),
      (found) => {
        // the same board anew: what moved flies; another filter is another board
        was.current = board.current && drawn.current === key ? placesOf(board.current) : null;
        drawn.current = key;
        setPages(columns.map(([tab, label, look], i) => [tab, label, look, found[i]]));
        setFailed("");
      },
      setFailed,
    );
  }, [key, newest]);
  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load, stamp]);
  useFresh(load, false);
  useLayoutEffect(() => {
    if (board.current && was.current) flyFrom(board.current, was.current);
    was.current = null;
  }, [pages]);
  if (!pages) return failed ? <Problem text={failed} /> : <Loading />;
  return (
    <>
      <Problem text={failed} />
      <div className="board" ref={board} style={{ ["--n" as string]: pages.length }}>
        {pages.map(([tab, label, look, page]) => (
          <section key={tab}>
            <h2>
              <i className={look} aria-hidden="true" />
              {label}
              <span className="muted num" key={page.counts[tab]}>
                {page.counts[tab]}
              </span>
            </h2>
            <ul>
              {page.rows.map((d) => (
                <li key={d.id} data-id={d.id} data-column={tab}>
                  <button type="button" className={d.urgent && d.state !== "closed" ? "urgent-card" : undefined} onClick={() => onOpen(d)}>
                    <span className="muted">
                      {docNo(d.number)}
                      <Due d={d} />
                    </span>
                    <b>{d.summary || "Зміст ще не вписано"}</b>
                    <span className="muted">
                      <span>{d.executor?.name ?? holder(d)}</span>
                      {d.urgent && <Urgent />}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {page.counts[tab] > ON_BOARD && (
              <button type="button" className="board-all" onClick={() => onAll(tab)}>
                Показати всі {page.counts[tab]}
              </button>
            )}
          </section>
        ))}
      </div>
    </>
  );
}

const loadColumns = (most: number): Column<Load>[] => [
  { key: "name", label: "Виконавець", width: 220, render: (x) => <b>{x.person.name}</b>, sort: (x) => x.person.name },
  {
    key: "load",
    label: "Навантаження",
    render: (x) => (
      <span className="load-bar" aria-hidden="true">
        <i style={{ transform: `scaleX(${x.work / most})` }} />
        <i className="late" style={{ transform: `scaleX(${x.late / most})` }} />
      </span>
    ),
    sort: (x) => x.work,
  },
  { key: "work", label: "У роботі", width: 130, render: (x) => <span className="num">{x.work}</span>, sort: (x) => x.work },
  { key: "late", label: "Прострочено", width: 150, render: (x) => <span className={x.late ? "num late-text" : "num"}>{x.late}</span>, sort: (x) => x.late * 1000 + x.work },
  { key: "review", label: "На перевірці", width: 150, render: (x) => <span className="num">{x.review}</span>, sort: (x) => x.review },
  { key: "closed", label: "Закрито за період", width: 190, render: (x) => <span className="num">{x.closed}</span>, sort: (x) => x.closed },
  { key: "ok", label: "Вчасно", width: 120, render: (x) => <span className="num">{x.closed ? `${Math.round((x.on_time / x.closed) * 100)}%` : "—"}</span>, sort: (x) => (x.closed ? x.on_time / x.closed : -1) },
];
const personText = (x: Load) => x.person.name;
const nobody: Load[] = [];

function People({ q, period: { start, end }, onPick }: { q: string; period: { start?: string; end?: string }; onPick: (id: number) => void }) {
  const [loads, setLoads] = useState<Load[] | null>(null);
  const [failed, setFailed] = useState("");
  const newest = useNewest();
  const load = useCallback(() => newest(api.workload(start, end), (l) => (setLoads(l), setFailed("")), setFailed), [start, end, newest]);
  useEffect(() => void load(), [load]);
  useFresh(load, false);
  const found = (loads ?? nobody).filter((x) => x.person.name.toLowerCase().includes(q.trim().toLowerCase()));
  const list = useList(found, loadColumns(Math.max(5, ...found.map((x) => x.work))), { key: "late", dir: -1 }, personText);
  if (!loads) return failed ? <Problem text={failed} /> : <Loading />;
  return (
    <section className="card fill">
      <Problem text={failed} />
      <ListTable tall rows={list.shown} columns={loadColumns(Math.max(5, ...found.map((x) => x.work)))} rowKey={(x) => x.person.id} sort={list.sort} onRow={(x) => onPick(x.person.id)} empty={<b>Нікого не знайдено</b>} />
      {list.long && list.pager}
    </section>
  );
}
