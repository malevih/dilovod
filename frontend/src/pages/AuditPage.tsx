/* «Журнал аудиту» (admin): who did what and when; filters, failed logins, CSV export. */
import { AdminHeader } from "../components/AdminHeader";
import { useEffect, useMemo, useState } from "react";
import { useLive } from "../live";
import { api, ApiError, type AuditEntry } from "../api";
import { compare, Loading, SearchBox, SortHeader, usePages, useSort } from "../components/ui";

type Key = "at" | "login" | "ip" | "action" | "object" | "details";

const COLUMNS: [Key, string][] = [
  ["at", "Час"],
  ["login", "Користувач"],
  ["ip", "Комп'ютер (IP)"],
  ["action", "Дія"],
  ["object", "Об'єкт"],
  ["details", "Деталі"],
];

const GROUPS: Record<string, string[] | null> = {
  "Усі дії": null,
  "Входи": ["login_ok", "logout", "session_ip_changed"],
  "Невдалі входи": ["login_failed", "login_locked"],
  "Користувачі": ["user_created", "user_changed", "profile_changed", "password_changed", "user_blocked", "user_unblocked"],
};

const TONE: Record<string, [string, string]> = {
  login_ok: ["var(--ok)", "var(--ok-bg)"],
  login_failed: ["var(--err)", "var(--err-bg)"],
  login_locked: ["var(--err)", "var(--err-bg)"],
  session_ip_changed: ["var(--warn)", "var(--warn-bg)"], // 1.6.4: another PC (ADR-0036)
  user_created: ["var(--blue-ink)", "var(--blue-bg)"],
  user_blocked: ["var(--err)", "var(--err-bg)"],
};

const browser = (agent: string) => {
  const name = /Edg\//.test(agent) ? "Edge" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : "";
  const os = /Windows/.test(agent) ? "Windows" : /Mac OS/.test(agent) ? "macOS" : /Linux/.test(agent) ? "Linux" : "";
  return [name, os].filter(Boolean).join(", ");
};

const at = (iso: string) =>
  new Date(iso).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default function AuditPage() {
  const [days, setDays] = useState(1);
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState("");
  const [action, setAction] = useState("Усі дії");
  const [user, setUser] = useState("");
  const [q, setQ] = useState("");
  const sort = useSort<Key>("at");

  useEffect(() => {
    document.title = "Журнал аудиту — dilovod";
    setRows(null);
    api.audit(days).then(setRows, (e) => setError(e instanceof ApiError ? e.message : String(e)));
  }, [days]);
  // a new line in the log (ADR-0032): silently, without «Завантаження…»
  useLive(
    (e) => e.action !== "error_logged",
    () => api.audit(days).then(setRows, () => undefined),
  );

  // the filter lists people by name; the value stays the login (two people may share a name)
  const people = useMemo(() => {
    const byLogin = new Map((rows ?? []).map((r) => [r.login, r.name]));
    return [...byLogin].sort((a, b) => a[1].localeCompare(b[1], "uk"));
  }, [rows]);
  const [failed, setFailed] = useState(0);
  const [failedSince, setFailedSince] = useState<string | null>(null);
  useEffect(() => {
    api.attention().then((a) => { setFailed(a.failed_logins); setFailedSince(a.failed_logins_since); }, () => undefined);
  }, [rows]);
  // The unseen failed logins may be older than the chosen period: open it down to the oldest.
  const showFailed = () => {
    const age = failedSince ? Math.ceil((Date.now() - new Date(failedSince).getTime()) / 86_400_000) : 1;
    setAction("Невдалі входи");
    setDays(Math.min(Math.max(age, days, 1), 366));
    pages.reset();
  };
  const seenFailed = async () => {
    await api.failedLoginsSeen();
    setFailed(0);
    window.dispatchEvent(new Event("dilovod:attention"));
  };
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase();
    const group = GROUPS[action];
    const key = (r: AuditEntry): string | number =>
      sort.key === "at" ? r.at : sort.key === "action" ? r.action_label : sort.key === "login" ? r.name : (r[sort.key] ?? "");
    return (rows ?? [])
      .filter((r) => !group || group.includes(r.action))
      .filter((r) => !user || r.login === user)
      .filter((r) => !words || [r.object, r.object_label, r.details, r.ip, r.action_label, r.login, r.name].join(" ").toLowerCase().includes(words))
      .sort((a, b) => compare(key(a), key(b)) * sort.dir);
  }, [rows, action, user, q, sort.key, sort.dir]);
  const pages = usePages(shown);

  const csv = () => {
    const lines = [["Час", "Користувач", "Логін", "IP", "Дія", "Об'єкт", "Деталі", "Браузер"], ...shown.map((r) => [r.at, r.name, r.login, r.ip ?? "", r.action_label, r.object_label, r.details, r.user_agent])];
    const text = lines.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
    link.download = `audit-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <>
      <AdminHeader>
        <button className="btn2" onClick={csv} disabled={!shown.length}>Вивантажити CSV</button>
      </AdminHeader>
      <div className="content">
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
          {[[1, "Сьогодні"], [7, "7 днів"], [30, "30 днів"], ...(![1, 7, 30].includes(days) ? [[days, `${days} дн.`]] : [])].map(([d, label]) => (
            <button key={d} className={days === d ? "chip on" : "chip"} aria-pressed={days === d} onClick={() => { setDays(d as number); pages.reset(); }}>
              {label}
            </button>
          ))}
          <span style={{ width: 1, height: 24, background: "var(--line)", margin: "0 4px" }} />
          <select className="sel" aria-label="Дія" value={action} onChange={(e) => { setAction(e.target.value); pages.reset(); }}>
            {Object.keys(GROUPS).map((g) => <option key={g}>{g}</option>)}
          </select>
          <select className="sel" aria-label="Користувач" value={user} onChange={(e) => { setUser(e.target.value); pages.reset(); }}>
            <option value="">Усі користувачі</option>
            {people.map(([login, name]) => <option key={login} value={login}>{name === login ? login : `${name} (${login})`}</option>)}
          </select>
          {failed > 0 && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--err)", fontWeight: 600 }}>
              <button className="chip" onClick={showFailed} title="Показати всі непереглянуті невдалі входи, навіть старші за обраний період">
                Непереглянутих невдалих входів: {failed} — показати
              </button>
              <button className="btn2 small" onClick={seenFailed}>Переглянуто</button>
            </span>
          )}
          <span className="spacer" />
          <SearchBox value={q} onChange={(v) => { setQ(v); pages.reset(); }} placeholder="Об'єкт, деталі, IP, файл" label="Пошук у журналі" />
        </div>
        {error && <div className="alert err" role="alert"><b>!</b><span>{error}</span></div>}
        {!rows && !error && <Loading />}
        {rows && (
          <section className="card" style={{ overflow: "hidden" }}>
            <div style={{ overflowX: "auto" }}>
              <table className="tbl">
                <thead>
                  <tr>
                    {COLUMNS.map(([key, label]) => (
                      <SortHeader key={key} label={label} active={sort.key === key} dir={sort.dir} onClick={() => sort.toggle(key)} />
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pages.shown.map((r, i) => {
                    const [fg, bg] = TONE[r.action] ?? ["var(--ink-2)", "var(--line-2)"];
                    return (
                      <tr key={`${r.at}-${i}`}>
                        <td className="num" style={{ whiteSpace: "nowrap", color: "var(--ink-2)" }}>{at(r.at)}</td>
                        <td>
                          <span style={{ fontWeight: 600 }}>{r.name}</span>
                          {r.name !== r.login && <span className="muted" style={{ display: "block", fontSize: 12 }}>{r.login}</span>}
                        </td>
                        <td className="mono" style={{ color: "var(--ink-2)" }}>{r.ip ?? "—"}</td>
                        <td><span className="pill" style={{ color: fg, background: bg }}>{r.action_label}</span></td>
                        <td style={{ color: "var(--ink-2)" }} title={r.object || undefined}>{r.object_label || "—"}</td>
                        <td className="muted" style={{ fontSize: 13 }} title={browser(r.user_agent) || undefined}>{r.details || "—"}</td>
                      </tr>
                    );
                  })}
                  {shown.length === 0 && (
                    <tr>
                      <td colSpan={6} style={{ padding: "40px 16px", textAlign: "center" }}>
                        <div style={{ fontSize: 16, fontWeight: 600 }}>Записів не знайдено</div>
                        <div className="muted" style={{ marginTop: 6 }}>Змініть період, дію чи пошуковий запит.</div>
                        <button className="chip" style={{ marginTop: 14 }} onClick={() => { setDays(30); setAction("Усі дії"); setUser(""); setQ(""); }}>
                          Скинути фільтри
                        </button>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="foot" style={{ display: "flex" }}>
              <span>Записи лише додаються: змінити чи видалити їх у програмі неможливо.</span>
              <span style={{ display: "flex", alignItems: "center", gap: 12 }}>{pages.footer}</span>
            </div>
          </section>
        )}
      </div>
    </>
  );
}
