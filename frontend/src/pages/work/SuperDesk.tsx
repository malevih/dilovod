/* Суперначальник's «Робочий стіл»: the new incoming one on the left, the journal on the right
   (redesign.md, rules 2, 5, 9). Enter registers; the date and the резолюція stay for the next. */
import { useState, type FormEvent } from "react";
import { api, ApiError, type Doc, type DocTab, type PersonPick, type User } from "../../api";
import { ListTable, NothingFound } from "../../components/DataTable";
import { Choice, DocCard, Problem } from "../../components/DocCard";
import { Over } from "../../components/Over";
import { docColumns, rowClass, useOpenDoc } from "../../components/doc";
import { DateField, Field, TextField } from "../../components/form";
import { useAction, useForm, useOffice } from "../../components/hooks";
import { shake } from "../../components/motion";
import { PeoplePicker } from "../../components/PeoplePicker";
import { useUndo } from "../../components/Undo";
import { Loading, Pager, SearchBox, Strip } from "../../components/ui";
import { dmy, docNo, todayIso } from "../../lib";
import { usePagedDocs } from "./usePagedDocs";

const TABS: [DocTab, string][] = [
  ["open", "Усі відкриті"],
  ["today", "Зареєстровано сьогодні"],
  ["unassigned", "Без виконавця"],
  ["late", "Прострочено"],
];

export default function SuperDesk({ user }: { user: User }) {
  const { people, items } = useOffice();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<DocTab>("open");
  const [fresh, setFresh] = useState<number | null>(null); // the row just registered flows in
  const list = usePagedDocs({ kind: "incoming", tab, q }, { key: "due", dir: 1 });
  const [away, setAway] = useState<Doc | null>(null); // registered, but the filter or the page hides it
  const card = useOpenDoc();
  const rows = list.data?.rows ?? [];
  const at = rows.findIndex((d) => d.id === card.doc?.id);
  return (
    <div className="workpage desk-super">
      <Register
        people={people}
        items={items}
        onRegistered={async (d) => {
          setFresh(d?.id ?? null);
          setAway(null);
          await list.load();
          setAway(d);
        }}
      />
      <div className="beside-list">
        <header className="work-head">
          <h2>Журнал</h2>
          <span className="spacer" />
          <SearchBox value={q} onChange={setQ} placeholder="№, зміст або прізвище" label="Пошук документа" width={420} />
        </header>
        <Problem text={list.failed} />
        {!list.data ? (
          !list.failed && <Loading />
        ) : (
          <>
            <Strip value={tab} onChange={setTab} tabs={TABS.map(([id, label]) => ({ id, label, n: list.data?.counts[id] ?? 0, late: id === "late" }))} />
            {away && !rows.some((d) => d.id === away.id) && (
              <div className="card off-list" role="status">
                {docNo(away.number)} зареєстровано, але на цій сторінці його не видно
                <button type="button" className="btn2" onClick={() => (setAway(null), void card.open(away))}>
                  Відкрити {docNo(away.number)}
                </button>
              </div>
            )}
            <section className="card fill">
              <ListTable
                rows={rows}
                columns={[
                  { ...docColumns.number, sort: true },
                  { ...docColumns.summary, sort: true },
                  { key: "who", label: "Кому", width: 220, sort: true, render: (d) => <To d={d} /> },
                  { ...docColumns.due, sort: true },
                  { ...docColumns.state, sort: true },
                ]}
                rowKey={(d) => d.id}
                sort={list.sort}
                onRow={card.open}
                rowClass={(d) => [rowClass(card.doc?.id ?? null)(d), d.id === fresh ? "row-in" : ""].join(" ")}
                empty={q ? <NothingFound q={q} onClear={() => setQ("")} /> : "Тут порожньо."}
              />
              <Pager total={list.data.counts[tab]} page={list.page} size={list.size} onPage={list.setPage} onSize={list.setSize} />
            </section>
          </>
        )}
      </div>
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
              void list.load();
            }}
            place={{ at, of: rows.length, go: (step) => card.open(rows[at + step]) }}
          />
        </Over>
      )}
    </div>
  );
}

const To = ({ d }: { d: Doc }) => {
  const names = (d.executor ? [d.executor] : d.addressees).map((p) => p.name).join(", ");
  return (
    <span className="cut" title={names}>
      {names}
    </span>
  );
};

type Lists = Pick<ReturnType<typeof useOffice>, "people" | "items">;

function Register({ people, items, onRegistered }: Lists & { onRegistered: (d: Doc | null) => void }) {
  const form = useForm({ number: "", date: todayIso(), summary: "", resolution: null as number | null, to: [] as PersonPick[], deadline: "", urgent: false });
  const v = form.values;
  const { busy, error, run } = useAction();
  const { offer } = useUndo();
  const [taken, setTaken] = useState(""); // the № is already in the journal: said by the field
  const [tried, setTried] = useState(false);
  const from = v.date > todayIso() ? v.date : todayIso(); // the earliest deadline: not past, not before the document
  const lost = (missing: boolean, text: string) => (tried && missing ? text : "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!v.number.trim() || !v.date || !v.deadline || v.deadline < from || !v.to.length) {
      setTried(true);
      shake(document.querySelector(".register .big")!);
      return;
    }
    void run(async () => {
      setTaken("");
      const doc = await api.register({ number: v.number, doc_date: v.date, resolution_id: v.resolution, super_deadline: v.deadline, addressee_ids: v.to.map((p) => p.id), urgent: v.urgent, summary: v.summary }).catch((err) => {
        if (!(err instanceof ApiError) || err.status !== 409) throw err;
        setTaken(err.message);
        shake(document.querySelector(".register .big")!);
        document.querySelector<HTMLInputElement>("#r-no")?.select();
        return null;
      });
      if (!doc) return; // everything typed stays
      // the date and the резолюція stay from the last one: a pile of papers is mostly alike
      form.reset({ ...v, number: "", summary: "", to: [], deadline: "", urgent: false });
      setTried(false);
      document.getElementById("r-no")?.focus();
      offer({ text: `Зареєстровано ${docNo(doc.number)}`, doc: doc.id, action: "document_registered", after: () => onRegistered(null) });
      onRegistered(doc);
    });
  };
  const urgent = (on: boolean) => {
    form.set("urgent", on);
    if (on && !v.deadline) form.set("deadline", from); // today at the earliest; one already picked stays
  };
  // several начальники or one співробітник (rule 2): the first one picked decides; after a
  // співробітник the next pick replaces him (first-trial.md, rule 2)
  const kind = v.to[0]?.role;
  const offered = people.filter((p) => p.role !== "superchief" && (kind !== "chief" || p.role === "chief"));
  return (
    <form className="card register" onSubmit={submit} aria-label="Новий вхідний" noValidate>
      <h1 id="page-title" tabIndex={-1}>
        Новий вхідний
      </h1>
      <div className="fields">
        <Field label="Вх. №" htmlFor="r-no" required error={lost(!v.number.trim(), "Впишіть номер") || taken}>
          <TextField id="r-no" value={v.number} onChange={(x) => (form.set("number", x), setTaken(""))} placeholder="1251" autoFocus clearLabel="Очистити номер" />
        </Field>
        <DateField label="Дата" required value={v.date} onChange={(x) => form.set("date", x)} missing={lost(!v.date, "Вкажіть дату")} />
      </div>
      <Field label="Стислий зміст" htmlFor="r-sum">
        <TextField id="r-sum" value={v.summary} onChange={(x) => form.set("summary", x)} placeholder="Може вписати виконавець" clearLabel="Очистити стислий зміст" />
      </Field>
      <Field label="Резолюція" htmlFor="r-res">
        <Choice id="r-res" items={items} kind="resolution" value={v.resolution} onChange={(x) => form.set("resolution", x)} />
      </Field>
      <Field label="Кому розписати" htmlFor="r-to" required error={lost(!v.to.length, "Оберіть хоча б одну людину")}>
        <PeoplePicker id="r-to" label="Кому розписати" people={offered} chosen={v.to} onChange={(x) => form.set("to", x)} single={kind === "user"} />
      </Field>
      <button type="button" role="switch" aria-checked={v.urgent} className="btn2 switch" onClick={() => urgent(!v.urgent)}>
        Терміново
        <i aria-hidden="true" />
      </button>
      <DateField label="Строк" required value={v.deadline} onChange={(x) => form.set("deadline", x)} min={from} missing={lost(!v.deadline || v.deadline < from, v.deadline ? `Не раніше ${dmy(from)}` : "Вкажіть строк")} days={[0, 1, 3, 10, 30]} shortcuts={false} />
      <Problem text={error} />
      <button className="btn1 big" disabled={busy} aria-busy={busy}>
        <span>Зареєструвати</span>
        <span aria-hidden="true">↵</span>
      </button>
    </form>
  );
}
