/* Співробітник's «Робочий стіл»: his documents on the left, the work itself on the right. */
import { useCallback, useEffect, useState } from "react";
import { api, type Doc, type User } from "../../api";
import { NothingFound } from "../../components/DataTable";
import { DocCard, Problem } from "../../components/DocCard";
import { Due, useOpenDoc } from "../../components/doc";
import { useOffice } from "../../components/hooks";
import { Loading, Pager, SearchBox, Strip, Urgent } from "../../components/ui";
import { docNo, dueOf, longToday, message } from "../../lib";
import { useFresh } from "../../components/hooks";
import { NewPrepared } from "./NewPrepared";
import { Page } from "./Page";
import { usePagedDocs } from "./usePagedDocs";

type Tab = "do" | "review" | "closed";
type Order = "due" | "number" | "summary";
const ORDERS: Record<Order, (a: Doc, b: Doc) => number> = {
  due: (a, b) => Number(b.urgent) - Number(a.urgent) || dueOf(a).localeCompare(dueOf(b)),
  number: (a, b) => a.number.localeCompare(b.number, "uk", { numeric: true }),
  summary: (a, b) => a.summary.localeCompare(b.summary, "uk"),
};

export default function WorkerDesk({ user }: { user: User }) {
  const { people, items } = useOffice();
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [failed, setFailed] = useState("");
  const [tab, setTab] = useState<Tab>("do");
  const [q, setQ] = useState("");
  const [order, setOrder] = useState<Order>("due");
  const [adding, setAdding] = useState(false);
  const card = useOpenDoc();
  const TEST: Record<Exclude<Tab, "closed">, (d: Doc) => boolean> = {
    do: (d) => d.state === "work",
    review: (d) => d.state === "review",
  };
  // the closed ones may be thousands: those come from the server page by page
  const closed = usePagedDocs({ kind: "incoming", tab: "closed", who: user.id, q: tab === "closed" ? q : "" }, { key: "date", dir: -1 });
  const { refresh } = card;
  const load = useCallback(async () => {
    try {
      const found = await api.desk();
      setDocs(found);
      setFailed("");
      return found;
    } catch (e) {
      setFailed(message(e));
      return [];
    }
  }, []);
  useFresh(load);
  // the first page open: the first document is already on the table
  const first = docs?.filter(TEST.do).sort(ORDERS.due)[0];
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!started && docs) {
      setStarted(true);
      if (first) void card.open(first);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs, started]);

  const text = q.trim().toLowerCase();
  const rows = tab === "closed" ? (closed.data?.rows ?? []) : (docs ?? []).filter((d) => TEST[tab](d) && `${d.number} ${d.summary}`.toLowerCase().includes(text)).sort(ORDERS[order]);
  // the search or another tab may leave the open document out of the list: the card says so
  const shown = card.doc;
  const outside = shown !== null && !rows.some((d) => d.id === shown.id);
  const find = () => {
    const its: Tab = shown?.state === "closed" ? "closed" : shown?.state === "review" ? "review" : "do";
    setTab(its);
    setQ(its === "closed" ? (shown?.number ?? "") : ""); // the closed ones come by pages: by its number it is on the first
  };
  const n = (t: Exclude<Tab, "closed">) => (docs ?? []).filter(TEST[t]).length;
  return (
    <Page
      title="Робочий стіл"
      note={longToday()}
      tools={
        <button type="button" className="btn2" onClick={() => setAdding(true)}>
          Новий підготовлений
        </button>
      }
    >
      <Problem text={failed || closed.failed} />
      {!docs ? (
        !failed && <Loading />
      ) : (
        <div className="beside">
          <div className="beside-list worker-list">
            <Strip
              value={tab}
              onChange={setTab}
              tabs={[
                { id: "do", label: "Виконати", n: n("do") },
                { id: "review", label: "Здано", n: n("review") },
                { id: "closed", label: "Закрито", n: closed.data?.counts.closed ?? 0 },
              ]}
            />
            <div className="list-tools">
              <SearchBox value={q} onChange={setQ} placeholder="№ або зміст" label="Пошук документа" width={2000} />
              {tab !== "closed" && (
                <select aria-label="Порядок" value={order} onChange={(e) => setOrder(e.target.value as Order)}>
                  <option value="due">За строком</option>
                  <option value="number">За номером</option>
                  <option value="summary">За змістом</option>
                </select>
              )}
            </div>
            <section className="card fill" key={tab}>
              <ul className="work-rows">
                {rows.map((d) => (
                  <li key={d.id}>
                    <button type="button" className={d.id === card.doc?.id ? "on" : undefined} onClick={() => card.open(d)}>
                      <span className="muted">
                        {docNo(d.number)}
                        {d.urgent && <Urgent />}
                        <Due d={d} />
                      </span>
                      <b>{d.summary || "Зміст ще не вписано"}</b>
                      {d.note && d.state === "work" && <span className="muted">Повернули на доопрацювання</span>}
                    </button>
                  </li>
                ))}
              </ul>
              {rows.length === 0 && <div className="table-empty">{q ? <NothingFound q={q} onClear={() => setQ("")} /> : <b>Тут порожньо</b>}</div>}
              {tab === "closed" && closed.data && closed.data.counts.closed > 10 && (
                <Pager total={closed.data.counts.closed} page={closed.page} size={closed.size} onPage={closed.setPage} onSize={closed.setSize} />
              )}
            </section>
          </div>
          {card.doc ? (
            <DocCard
              wide
              doc={card.doc}
              user={user}
              people={people}
              items={items}
              onDirty={card.setDirty}
              onFind={outside ? find : undefined}
              onChanged={(d) => {
                refresh(d);
                void load();
                void closed.load();
              }}
            />
          ) : (
            <section className="card fill nothing">Оберіть документ ліворуч.</section>
          )}
        </div>
      )}
      {adding && <NewPrepared user={user} people={people} items={items} onClose={() => setAdding(false)} onMade={() => setAdding(false)} />}
    </Page>
  );
}
