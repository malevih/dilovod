/* «Звірка» (docs/contracts/stages4-7.md, rules 13–16): not an act — where every document is, in
   which справа, and whether it was found there. «Не знайдено» stays red until someone finds it. */
import { useEffect, useState } from "react";
import { api, type ReconcileRow } from "../api";
import { DataTable } from "../components/DataTable";
import { Field, TextField } from "../components/form";
import { useAction } from "../components/hooks";
import { Loading, Modal, Urgent } from "../components/ui";
import { dmy, docNo, message } from "../lib";

type Show = "all" | "unchecked" | "missing" | "unfiled";
const KEEP: Record<Show, (r: ReconcileRow) => boolean> = {
  all: () => true,
  unchecked: (r) => !r.mark,
  missing: (r) => r.mark?.found === false,
  unfiled: (r) => !r.document.filing,
};
const SHOW: [Show, string][] = [
  ["all", "Усі"],
  ["unchecked", "Ще не перевірено"],
  ["missing", "Не знайдено"],
  ["unfiled", "Не долучено до справи"],
];
const where = (r: ReconcileRow) => r.document.filing?.location_label ?? "не долучено";
const place = (r: ReconcileRow) => {
  const f = r.document.filing;
  return f ? `${f.case_number}${f.volume ? ` · т. ${f.volume}` : ""}${f.sheets ? ` · арк. ${f.sheets}` : ""}` : "";
};

export default function ReconcilePage() {
  const [rows, setRows] = useState<ReconcileRow[] | null>(null);
  const [show, setShow] = useState<Show>("all");
  const [missing, setMissing] = useState<ReconcileRow | null>(null);
  const [failed, setFailed] = useState("");
  const { busy, run } = useAction();
  useEffect(() => {
    document.title = "Звірка — Діловод";
    api.reconcile().then(setRows, (e) => setFailed(message(e)));
  }, []);
  const mark = (row: ReconcileRow, found: boolean, comment = "") =>
    run(async () => {
      const m = await api.mark(row.document.id, found, comment);
      setRows((all) => all && all.map((r) => (r.document.id === row.document.id ? { ...r, mark: m } : r)));
    });
  const count = (s: Show) => (rows ?? []).filter(KEEP[s]).length;
  return (
    <>
      <header className="topbar">
        <h1 id="page-title" tabIndex={-1}>
          Звірка
        </h1>
        <span className="spacer" />
        <a className="btn2" href="/api/reconcile.xlsx" download>
          Вивантажити в Excel
        </a>
      </header>
      <div className="content">
        {failed && <p className="error" role="alert">{failed}</p>}
        {!rows ? (
          !failed && <Loading />
        ) : (
          <DataTable
            title={`Перевірено ${rows.length - count("unchecked")} з ${rows.length}`}
            right={
              <label className="who-select">
                <span className="muted">Показати</span>
                <select value={show} onChange={(e) => setShow(e.target.value as Show)}>
                  {SHOW.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l} {count(v)}
                    </option>
                  ))}
                </select>
              </label>
            }
            rows={rows.filter(KEEP[show])}
            rowKey={(r) => r.document.id}
            match={(r) => `${r.document.number} ${r.document.summary} ${place(r)} ${r.document.executor?.name ?? ""}`}
            placeholder="№, зміст або справа"
            searchLabel="Пошук у звірці"
            initialSort={{ key: "mark", dir: 1 }}
            rowClass={(r) => (r.mark?.found === false ? "late" : r.mark ? "done" : undefined)}
            columns={[
              {
                key: "no",
                label: "№",
                render: (r) => (
                  <span className="docno">
                    {docNo(r.document.number)}
                    {r.document.urgent && <Urgent />}
                  </span>
                ),
                sort: (r) => r.document.number,
              },
              { key: "date", label: "Дата", render: (r) => <span className="num">{dmy(r.document.doc_date)}</span>, sort: (r) => r.document.doc_date },
              { key: "what", label: "Стислий зміст", render: (r) => <span className="cut">{r.document.summary || "—"}</span> },
              { key: "who", label: "Виконавець", render: (r) => r.document.executor?.name ?? "—", sort: (r) => r.document.executor?.name ?? "" },
              { key: "case", label: "Справа", render: (r) => place(r) || <span className="muted">—</span>, sort: place },
              { key: "where", label: "Де зараз", render: (r) => (r.document.filing ? where(r) : <span className="muted">не долучено</span>), sort: where },
              { key: "resp", label: "Відповідальний", render: (r) => r.document.filing?.responsible.name ?? "—", sort: (r) => r.document.filing?.responsible.name ?? "" },
              {
                key: "mark",
                label: "Звірка",
                // not checked first, then «не знайдено», then found
                sort: (r) => (!r.mark ? 0 : r.mark.found ? 2 : 1),
                render: (r) => (
                  <span className="mark-cell" title={r.mark ? `${r.mark.found ? "є" : "не знайдено"} · ${r.mark.by}, ${dmy(r.mark.at)}${r.mark.comment ? ` — ${r.mark.comment}` : ""}` : "ще не перевірено"}>
                    <button type="button" className="btn2 small" aria-pressed={r.mark?.found === true} disabled={busy} onClick={() => mark(r, true)}>
                      Є
                    </button>
                    <button type="button" className="btn2 small" aria-pressed={r.mark?.found === false} disabled={busy} onClick={() => setMissing(r)}>
                      Не знайдено
                    </button>
                  </span>
                ),
              },
            ]}
            empty={show === "all" ? "Документів для звірки немає." : "Таких немає."}
          />
        )}
      </div>
      {missing && (
        <Missing
          row={missing}
          onClose={() => setMissing(null)}
          onSave={async (comment) => {
            await mark(missing, false, comment);
            setMissing(null);
          }}
        />
      )}
    </>
  );
}

function Missing({ row, onClose, onSave }: { row: ReconcileRow; onClose: () => void; onSave: (comment: string) => Promise<void> }) {
  const [comment, setComment] = useState(row.mark?.found === false ? row.mark.comment : "");
  const save = () => onSave(comment);
  return (
    <Modal title={`Не знайдено ${docNo(row.document.number)}`} subtitle={place(row) || "не долучено до справи"} width={480} onClose={onClose} onSave={save}>
      <Field label="Де шукали, що відомо" htmlFor="m-comment">
        <TextField id="m-comment" value={comment} onChange={setComment} autoFocus maxLength={500} />
      </Field>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button type="button" className="btn1" onClick={save}>
          Позначити «не знайдено»
        </button>
      </div>
    </Modal>
  );
}
