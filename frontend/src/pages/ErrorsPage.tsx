/* «Помилки програми» (admin only): errors of dilovod itself, never the person's mistakes.
   Server errors (the person saw a code), browser errors, files that could not be read.
   The same error again is one row with a count. Opening the page counts as having looked
   (the badge in the menu clears); the new rows keep a dot while the page is open. A click on a
   row opens the whole error (stages4-7.md, rule 17: the shared table, details in a card). */
import { AdminHeader } from "../components/AdminHeader";
import { useEffect, useState } from "react";
import { api, ApiError, type ErrorEntry, type ServerState } from "../api";
import { DataTable } from "../components/DataTable";
import { Empty, Icon, Loading, Modal } from "../components/ui";
import { when } from "../lib";

/** Everything a developer needs, one error after another, plain text. */
function asText(rows: ErrorEntry[]): string {
  const lines = [`Діловод — помилки програми, ${new Date().toLocaleString("uk-UA")}`, ""];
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
  const [open, setOpen] = useState<ErrorEntry | null>(null);
  const [unseen, setUnseen] = useState<Set<number>>(new Set());

  useEffect(() => {
    document.title = "Помилки програми — Діловод";
    api.errors().then(
      (list) => {
        setRows(list);
        const fresh = list.filter((r) => !r.seen).map((r) => r.id);
        setUnseen(new Set(fresh));
        if (fresh.length) {
          // looked at: the menu badge clears; the rows keep their dot on this screen
          api.errorsSeen().then(() => window.dispatchEvent(new Event("dilovod:attention")), () => undefined);
        }
      },
      (e) => setError(e instanceof ApiError ? e.message : String(e)),
    );
  }, []);

  return (
    <>
      <AdminHeader>
        <button className="btn2" onClick={() => rows && download(asText(rows))} disabled={!rows?.length}>
          <Icon name="download" size={16} />
          Зберегти в TXT
        </button>
      </AdminHeader>
      <div className="content">
        {error && <p className="error" role="alert">{error}</p>}
        {!rows && !error && <Loading />}
        <Server />
        {rows && !rows.length && <Empty icon="check" title="Помилок немає" text="Програма поки що працює без збоїв." />}
        {rows && rows.length > 0 && (
          <DataTable
            title="Помилки програми"
            rows={rows}
            rowKey={(r) => r.id}
            match={(r) => [r.message, r.detail, r.path, r.request_id, r.login, r.name, r.kind_label].join(" ")}
            placeholder="Код, текст, хто"
            searchLabel="Пошук помилок"
            initialSort={{ key: "last", dir: -1 }}
            onRow={setOpen}
            empty="Нічого не знайдено."
            columns={[
              {
                key: "kind",
                label: "Де",
                sort: (r) => r.kind_label,
                render: (r) => (
                  <span className="cell-line">
                    <span className={unseen.has(r.id) ? "new-dot on" : "new-dot"} aria-label={unseen.has(r.id) ? "нова" : undefined} />
                    {r.kind_label}
                  </span>
                ),
              },
              { key: "message", label: "Що сталося", render: (r) => <span className="cut" title={r.path || undefined}>{r.message}</span>, sort: (r) => r.message },
              { key: "count", label: "Разів", render: (r) => <span className="num">{r.count}</span>, sort: (r) => r.count, align: "right" },
              { key: "last", label: "Останній раз", render: (r) => when(r.last_at), sort: (r) => r.last_at },
              { key: "login", label: "Хто", render: (r) => r.name || "—", sort: (r) => r.name },
              { key: "code", label: "Код", render: (r) => <span className="num">{r.request_id || "—"}</span> },
            ]}
          />
        )}
      </div>
      {open && (
        <Modal title={open.message} subtitle={`${open.kind_label} · ${open.path || "—"} · разів ${open.count}`} width={760} onClose={() => setOpen(null)}>
          <p className="muted" style={{ margin: 0 }}>
            Перший раз {when(open.first_at)}, останній {when(open.last_at)} · {open.name || "—"} · код {open.request_id || "—"}
          </p>
          <pre className="error-detail">{open.detail || "—"}</pre>
        </Modal>
      )}
    </>
  );
}

const size = (bytes: number) => (bytes < 1024 ** 3 ? `${Math.max(1, Math.round(bytes / 1024 ** 2))} МБ` : `${(bytes / 1024 ** 3).toLocaleString("uk-UA", { maximumFractionDigits: 1 })} ГБ`);
const OLD_COPY_MS = 2 * 86_400_000;
const LITTLE_ROOM = 5 * 1024 ** 3;

/** How the server is, in a line over the errors (first-trial.md, rule 8). */
function Server() {
  const [state, setState] = useState<ServerState | null>(null);
  useEffect(() => {
    api.server().then(setState, () => undefined); // without it the errors are still here
  }, []);
  if (!state) return null;
  const { panel } = state;
  const copy = panel?.last_backup_at ?? null;
  const facts: [string, string, boolean?][] = [
    ["Працює з", when(state.started_at)],
    ["База", size(state.database_bytes)],
    ["Остання копія", copy ? when(copy) : panel ? "немає" : "панель ще не записала", !!panel && (!copy || Date.now() - Date.parse(copy) > OLD_COPY_MS)],
    ...(panel?.disk_free_bytes != null ? [[`Вільно на ${panel.disk || "диску"}`, size(panel.disk_free_bytes), panel.disk_free_bytes < LITTLE_ROOM] as [string, string, boolean]] : []),
    ["Версія", state.version],
  ];
  return (
    <dl className="card server" aria-label="Стан сервера">
      {facts.map(([k, v, bad]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd className={bad ? "num late-text" : "num"}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
