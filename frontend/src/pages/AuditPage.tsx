/* «Журнал аудиту» (admin): who did what and when; filters, failed logins, CSV export — on the
   shared table (stages4-7.md, rule 17). */
import { AdminHeader } from "../components/AdminHeader";
import { useEffect, useMemo, useState } from "react";
import { useLive } from "../live";
import { api, ApiError, type AuditEntry } from "../api";
import { DataTable } from "../components/DataTable";
import { Loading } from "../components/ui";

const GROUPS: Record<string, string[] | null> = {
  "Усі дії": null,
  "Входи": ["login_ok", "logout", "session_ip_changed"],
  "Невдалі входи": ["login_failed", "login_locked"],
  "Користувачі": ["user_created", "user_changed", "profile_changed", "password_changed", "user_blocked", "user_unblocked"],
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

  useEffect(() => {
    document.title = "Журнал аудиту — Діловод";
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
  };
  const seenFailed = async () => {
    await api.failedLoginsSeen();
    setFailed(0);
    window.dispatchEvent(new Event("dilovod:attention"));
  };
  const shown = useMemo(() => {
    const group = GROUPS[action];
    return (rows ?? []).filter((r) => (!group || group.includes(r.action)) && (!user || r.login === user));
  }, [rows, action, user]);

  const csv = () => {
    const lines = [["Час", "Користувач", "Логін", "IP", "Дія", "Об'єкт", "Деталі", "Браузер"], ...shown.map((r) => [r.at, r.name, r.login, r.ip ?? "", r.action_label, r.object_label, r.details, r.user_agent])];
    const text = lines.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
    link.download = `audit-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const periods = [[1, "Сьогодні"], [7, "7 днів"], [30, "30 днів"], [366, "Рік"], ...(![1, 7, 30, 366].includes(days) ? [[days, `${days} дн.`]] : [])] as const;
  return (
    <>
      <AdminHeader>
        <button className="btn2" onClick={csv} disabled={!shown.length}>
          Вивантажити CSV
        </button>
      </AdminHeader>
      <div className="content">
        {failed > 0 && (
          <p className="attention">
            <button type="button" className="who-link" onClick={showFailed}>
              Непереглянуті невдалі входи <span className="count">{failed}</span>
            </button>
            <button type="button" className="btn2 small" onClick={seenFailed}>
              Переглянуто
            </button>
          </p>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {!rows && !error && <Loading />}
        {rows && (
          <DataTable
            title="Журнал"
            right={
              <>
                <select aria-label="Період" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                  {periods.map(([d, label]) => (
                    <option key={d} value={d}>
                      {label}
                    </option>
                  ))}
                </select>
                <select aria-label="Дія" value={action} onChange={(e) => setAction(e.target.value)}>
                  {Object.keys(GROUPS).map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
                <select aria-label="Користувач" value={user} onChange={(e) => setUser(e.target.value)}>
                  <option value="">Усі користувачі</option>
                  {people.map(([login, name]) => (
                    <option key={login} value={login}>
                      {name === login ? login : `${name} (${login})`}
                    </option>
                  ))}
                </select>
              </>
            }
            rows={shown}
            rowKey={(r) => `${r.at}-${r.login}-${r.action}-${r.object}`}
            match={(r) => [r.object, r.object_label, r.details, r.ip, r.action_label, r.login, r.name].join(" ")}
            placeholder="Об'єкт, деталі, IP"
            searchLabel="Пошук у журналі"
            initialSort={{ key: "at", dir: -1 }}
            empty="Записів не знайдено. Змініть період, дію чи пошук."
            columns={[
              { key: "at", label: "Час", render: (r) => <span className="num">{at(r.at)}</span>, sort: (r) => r.at },
              {
                key: "login",
                label: "Користувач",
                render: (r) => (
                  <span className="cut">
                    {r.name}
                    {r.name !== r.login && <span className="muted"> · {r.login}</span>}
                  </span>
                ),
                sort: (r) => r.name,
              },
              { key: "ip", label: "IP", render: (r) => <span className="num">{r.ip ?? "—"}</span>, sort: (r) => r.ip ?? "" },
              { key: "action", label: "Дія", render: (r) => r.action_label, sort: (r) => r.action_label },
              { key: "object", label: "Об'єкт", render: (r) => <span className="cut" title={r.object || undefined}>{r.object_label || "—"}</span>, sort: (r) => r.object_label },
              { key: "details", label: "Деталі", render: (r) => <span className="cut muted" title={[r.details, browser(r.user_agent)].filter(Boolean).join(" · ") || undefined}>{r.details || "—"}</span> },
            ]}
          />
        )}
      </div>
    </>
  );
}
