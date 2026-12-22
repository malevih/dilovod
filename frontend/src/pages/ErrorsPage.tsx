/* «Помилки програми» (admin only): errors of dilovod itself, never the person's mistakes.
   Server errors (the person saw a code), browser errors, files that could not be read.
   The same error again is one row with a count. Opening the page counts as having looked
   (the badge in the menu clears); the new rows stay marked until the mouse rests on them. */
import { AdminHeader } from "../components/AdminHeader";
import { useEffect, useMemo, useState } from "react";
import { api, ApiError, type ErrorEntry } from "../api";
import { compare, Empty, Icon, Loading, SearchBox, SortHeader, useSort } from "../components/ui";
import { when } from "../lib";
import { useFresh, type FreshState } from "../components/useFresh";

type Key = "kind" | "message" | "count" | "last" | "login";

const COLUMNS: [Key, string][] = [
  ["kind", "Де"],
  ["message", "Що сталося"],
  ["count", "Разів"],
  ["last", "Останній раз"],
  ["login", "Хто"],
];

const KEYS: Record<Key, (r: ErrorEntry) => string | number> = {
  kind: (r) => r.kind_label,
  message: (r) => r.message,
  count: (r) => r.count,
  last: (r) => r.last_at,
  login: (r) => r.name,
};

/** Everything a developer needs, one error after another, plain text. */
function asText(rows: ErrorEntry[]): string {
  const lines = [`dilovod — помилки програми, ${new Date().toLocaleString("uk-UA")}`, ""];
  for (const r of rows) {
    lines.push(
      `[${r.kind_label}] ${r.message}`,
      `  де: ${r.path || "—"}; разів: ${r.count}; перший: ${r.first_at}; останній: ${r.last_at}`,
      `  хто: ${r.login ? (r.name === r.login ? r.login : `${r.name} (${r.login})`) : "—"}; код: ${r.request_id || "—"}`,
      ...(r.detail ? r.detail.split("\n").map((l) => `  ${l}`) : []),
      "",
    );
  }
  return lines.join("\r\n");
}

function download(text: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `dilovod-pomylky-${new Date().toISOString().slice(0, 10)}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ErrorsPage() {
  const [rows, setRows] = useState<ErrorEntry[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const fresh = useFresh(); // the server learns «seen» when the screen opens (the menu badge)
  const sort = useSort<Key>("last");

  useEffect(() => {
    document.title = "Помилки програми — dilovod";
    api.errors().then(
      (list) => {
        setRows(list);
        const unseen = list.filter((r) => !r.seen).map((r) => r.id);
        fresh.mark(unseen.map((id) => `e${id}`));
        if (unseen.length) {
          // looked at: the menu badge clears; the rows stay marked on this screen
          api.errorsSeen().then(() => window.dispatchEvent(new Event("dilovod:attention")), () => undefined);
        }
      },
      (e) => setError(e instanceof ApiError ? e.message : String(e)),
    );
    // fresh.mark is stable
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = useMemo(() => {
    const words = q.trim().toLowerCase();
    return (rows ?? [])
      .filter((r) => !words || [r.message, r.detail, r.path, r.request_id, r.login, r.name, r.kind_label].join(" ").toLowerCase().includes(words))
      .sort((a, b) => compare(KEYS[sort.key](a), KEYS[sort.key](b)) * sort.dir);
  }, [rows, q, sort.key, sort.dir]);

  return (
    <>
      <AdminHeader>
        <button className="btn2" onClick={() => rows && download(asText(shown))} disabled={!rows?.length} title="Усі помилки, що на екрані, одним файлом — віддати розробнику">
          <Icon name="download" size={16} />
          Зберегти в TXT
        </button>
      </AdminHeader>
      <div className="content">
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Тут лише збої самої програми: користувач бачив «Внутрішня помилка, код …», помилка в браузері або файл, який не вдалося прочитати.
          Однакові збої — один рядок із лічильником. Нові позначені крапкою.
        </p>
        {error && <div className="alert err" role="alert"><b>!</b><span>{error}</span></div>}
        {!rows && !error && <Loading />}
        {rows && !rows.length && <Empty icon="check" tone="green" title="Помилок немає" text="Програма поки що працює без збоїв." />}
        {rows && rows.length > 0 && (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <SearchBox value={q} onChange={setQ} placeholder="Код, текст, хто" label="Пошук помилок" width={340} />
              <span className="muted" style={{ fontSize: 13 }}>{q ? `Знайдено: ${shown.length} з ${rows.length}` : `Усього: ${rows.length}`}</span>
            </div>
            <section className="card" style={{ overflow: "hidden" }}>
              <div style={{ overflowX: "auto" }}>
                <table className="tbl errors">
                  <thead>
                    <tr>
                      {COLUMNS.map(([key, label]) => (
                        <SortHeader key={key} label={label} active={sort.key === key} dir={sort.dir} onClick={() => sort.toggle(key)} />
                      ))}
                      <th>Код</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <ErrorRow
                        key={r.id}
                        row={r}
                        state={fresh.state(`e${r.id}`)}
                        open={open === r.id}
                        onToggle={() => setOpen(open === r.id ? null : r.id)}
                        watch={fresh.watch(`e${r.id}`)}
                      />
                    ))}
                    {shown.length === 0 && (
                      <tr>
                        <td colSpan={6} className="muted" style={{ padding: "32px 16px", textAlign: "center" }}>
                          Нічого не знайдено за «{q}».
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </>
  );
}

function ErrorRow({
  row,
  state,
  open,
  onToggle,
  watch,
}: {
  row: ErrorEntry;
  state: FreshState;
  open: boolean;
  onToggle: () => void;
  watch: ReturnType<ReturnType<typeof useFresh>["watch"]>;
}) {
  const cls = state === "fresh" ? "fresh" : state === "fading" ? "fadeout" : undefined;
  return (
    <>
      <tr className={cls} {...watch}>
        <td style={{ whiteSpace: "nowrap" }}>
          <span className="cell-line">
            <span className={state === "fresh" ? "new-dot on" : "new-dot"} aria-label={state ? "нова" : undefined} />
            {row.kind_label}
          </span>
        </td>
        <td>
          <button className="linkish" onClick={onToggle} aria-expanded={open} style={{ textAlign: "left" }}>
            {row.message}
          </button>
          {row.path && <div className="muted" style={{ fontSize: 12 }}>{row.path}</div>}
        </td>
        <td>{row.count}</td>
        <td style={{ whiteSpace: "nowrap" }}>{when(row.last_at)}</td>
        <td>
          {row.name || "—"}
          {row.name !== row.login && <span className="muted" style={{ display: "block", fontSize: 12 }}>{row.login}</span>}
        </td>
        <td><code>{row.request_id || "—"}</code></td>
      </tr>
      {open && (
        <tr>
          <td colSpan={6}>
            <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>
              Перший раз: {when(row.first_at)}
            </div>
            <pre style={{ margin: 0, maxHeight: 320, overflow: "auto", fontSize: 12, whiteSpace: "pre-wrap" }}>{row.detail || "—"}</pre>
          </td>
        </tr>
      )}
    </>
  );
}
