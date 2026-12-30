/* Начальник's «Робочий стіл» (redesign.md, rule 6): what waits for him now, and nothing else. */
import { useState } from "react";
import { api, type Doc, type User } from "../../api";
import { DocCard, Problem } from "../../components/DocCard";
import { docColumns, docText, rowClass, useOpenDoc } from "../../components/doc";
import { ListTable, NothingFound, useList, type Column } from "../../components/DataTable";
import { useFresh, useOffice } from "../../components/hooks";
import { Loading, SearchBox, Strip } from "../../components/ui";
import { longToday, look, message } from "../../lib";
import { Page } from "./Page";

type Job = "wait" | "review" | "own" | "late";
const ACTION: Record<Job, string> = { wait: "Призначити", review: "Перевірити", own: "Виконати", late: "Подивитись" };
const docs0: Doc[] = [];

/** What he has to do with it; null: it is in other hands and in time. */
function jobOf(d: Doc, me: number): Job | null {
  const mine = d.addressees.some((p) => p.id === me) && (!d.chief || d.chief.id === me);
  if (d.executor?.id === me || d.helpers.some((p) => p.id === me)) return d.state === "work" ? "own" : null;
  if (d.state === "unassigned") return mine ? "wait" : null;
  if (d.state === "review") return mine ? "review" : null;
  return look(d).kind === "late" ? "late" : null;
}

export default function ChiefDesk({ user }: { user: User }) {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [failed, setFailed] = useState("");
  const [tab, setTab] = useState<Job | "">("");
  const card = useOpenDoc();
  const { people, items, reload: reloadOffice } = useOffice();
  const load = () => api.desk().then((d) => (setDocs(d), setFailed("")), (e) => setFailed(message(e)));
  useFresh(load);

  const mine = (docs ?? docs0).filter((d) => jobOf(d, user.id));
  const n = (job: Job) => mine.filter((d) => jobOf(d, user.id) === job).length;
  const small = card.doc !== null;
  const columns: Column<Doc>[] = [
    docColumns.number,
    docColumns.summary,
    ...(small
      ? []
      : [
          {
            key: "from",
            label: "Від кого",
            width: 220,
            render: (d: Doc) => <span className="muted">{d.state === "review" ? `виконав ${d.executor?.name}` : jobOf(d, user.id) === "late" ? `у роботі, ${d.executor?.name}` : "суперначальник"}</span>,
            sort: (d: Doc) => d.executor?.name ?? "",
          },
        ]),
    docColumns.due,
    { key: "job", label: "Дія", width: 180, render: (d) => <span className="row-do">{ACTION[jobOf(d, user.id) ?? "late"]}</span>, sort: (d) => ["wait", "review", "own", "late"].indexOf(jobOf(d, user.id) ?? "late") },
  ];
  const list = useList(tab ? mine.filter((d) => jobOf(d, user.id) === tab) : mine, columns, { key: "due", dir: 1 }, docText);
  const at = list.found.findIndex((d) => d.id === card.doc?.id);
  return (
    <Page title="Робочий стіл" note={longToday()} tools={<SearchBox value={list.q} onChange={list.setQ} placeholder="№, зміст або прізвище" label="Пошук документа" width={420} />}>
      <Problem text={failed} />
      {!docs ? (
        !failed && <Loading />
      ) : (
        <div className="beside">
          <div className="beside-list">
            <Strip
              value={tab}
              onChange={(t) => (setTab(t), list.resetPage())}
              tabs={[
                { id: "", label: "Усе", n: mine.length },
                { id: "wait", label: "Розписати", n: n("wait") },
                { id: "review", label: "Перевірити", n: n("review") },
                { id: "own", label: "Виконати самому", n: n("own") },
                { id: "late", label: "Прострочено", n: n("late"), late: true },
              ]}
            />
            <section className="card fill" key={tab}>
              <ListTable
                tall
                rows={list.shown}
                columns={columns}
                rowKey={(d) => d.id}
                sort={list.sort}
                onRow={card.open}
                rowClass={rowClass(card.doc?.id ?? null)}
                empty={
                  list.q ? (
                    <NothingFound q={list.q} onClear={() => list.setQ("")} />
                  ) : (
                    <>
                      <b>Усе зроблено</b>
                      Нове з'явиться тут, щойно його розпишуть або здадуть на перевірку.
                    </>
                  )
                }
              />
              {list.long && list.pager}
            </section>
          </div>
          {card.doc && (
            <DocCard
              doc={card.doc}
              user={user}
              people={people}
              items={items}
              onClose={card.close}
              onDirty={card.setDirty}
              onChanged={(d) => {
                card.refresh(d);
                void load();
                void reloadOffice(); // how much everybody has now
              }}
              place={{ at, of: list.found.length, go: (step) => card.open(list.found[at + step]) }}
            />
          )}
        </div>
      )}
    </Page>
  );
}
