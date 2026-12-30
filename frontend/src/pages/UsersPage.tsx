/* «Користувачі» (admin only): search, filter, sort, create, name and role, new password, sessions (1.6.2), block / unblock. */
import { AdminHeader } from "../components/AdminHeader";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLive } from "../live";
import { api, ApiError, type User, type UserRow } from "../api";
import { BlockDialog, EditUserDialog, NewUserDialog, PasswordDialog } from "../components/UserDialogs";
import { SessionsDialog } from "../components/Sessions";
import { compare, Icon, Loading, RowMenu, SearchBox, SortHeader, Toast, useSort } from "../components/ui";
import { when } from "../lib";

type Key = "name" | "role" | "state" | "last" | "created";
type Filter = "all" | "active" | "blocked";

const COLUMNS: [Key, string][] = [
  ["name", "Користувач"],
  ["role", "Роль"],
  ["state", "Стан"],
  ["last", "Останній вхід"],
  ["created", "Створено"],
];

const KEYS: Record<Key, (u: UserRow) => string | number> = {
  name: (u) => u.name.toLowerCase(),
  role: (u) => u.role_label,
  state: (u) => (u.blocked ? 1 : 0),
  last: (u) => u.last_login ?? "",
  created: (u) => u.created_at,
};

const CHIPS: [Filter, string][] = [
  ["all", "Усі"],
  ["active", "Активні"],
  ["blocked", "Заблоковані"],
];

const fits = (u: UserRow, f: Filter) => f === "all" || (f === "blocked") === u.blocked;

export default function UsersPage({ me }: { me: User }) {
  const [rows, setRows] = useState<UserRow[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [dialog, setDialog] = useState<{ kind: "new" } | { kind: "edit" | "password" | "block" | "sessions"; user: UserRow } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const sort = useSort<Key>("name", 1);

  const load = useCallback(() => {
    api.users().then(setRows, (e) => setError(e instanceof ApiError ? e.message : String(e)));
  }, []);
  useEffect(() => {
    document.title = "Користувачі — dilovod";
    load();
  }, [load]);
  useLive((e) => e.action.startsWith("user_"), load); // another admin's change (ADR-0032)

  const shown = useMemo(() => {
    const text = q.trim().toLowerCase();
    return (rows ?? [])
      .filter((u) => fits(u, filter) && (!text || u.login.includes(text) || `${u.last_name} ${u.first_name}`.toLowerCase().includes(text)))
      .sort((a, b) => compare(KEYS[sort.key](a), KEYS[sort.key](b)) * sort.dir);
  }, [rows, q, filter, sort.key, sort.dir]);

  const done = (text: string) => {
    setDialog(null);
    setToast(text);
    load();
  };
  const unblock = async (u: UserRow) => {
    try {
      await api.unblock(u.id);
      done(`${u.name} знову може входити`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  };

  return (
    <>
      <AdminHeader>
        <button className="btn1" onClick={() => setDialog({ kind: "new" })}>
          <Icon name="plus" size={16} width={2.2} />
          Новий користувач
        </button>
      </AdminHeader>
      <div className="content">
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
          {CHIPS.map(([id, label]) => (
            <button key={id} className={filter === id ? "chip on" : "chip"} aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label} <b>{(rows ?? []).filter((u) => fits(u, id)).length}</b>
            </button>
          ))}
          <span className="spacer" />
          <SearchBox value={q} onChange={setQ} placeholder="Пошук за прізвищем або логіном" label="Пошук користувачів" width={320} />
        </div>
        {error && <div className="alert err" role="alert"><b>!</b><span>{error}</span></div>}
        {!rows && !error && <Loading />}
        {rows && (
          <section className="card" style={{ overflow: "hidden" }}>
            <table className="tbl">
              <thead>
                <tr>
                  {COLUMNS.map(([key, label]) => (
                    <SortHeader key={key} label={label} active={sort.key === key} dir={sort.dir} onClick={() => sort.toggle(key)} />
                  ))}
                  <th style={{ textAlign: "right" }}>Дії</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((u) => {
                  const plain = u.role === "user";
                  const self = u.id === me.id;
                  return (
                    <tr key={u.id} style={{ opacity: u.blocked ? 0.6 : 1 }}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <span className="initial" aria-hidden="true">{u.name.slice(0, 1)}</span>
                          <span style={{ display: "flex", flexDirection: "column" }}>
                            <b>
                              {u.last_name ? `${u.last_name} ${u.first_name}` : u.login}
                              {self && <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}> (ви)</span>}
                            </b>
                            {u.last_name && <span className="muted" style={{ fontSize: 12 }}>{[u.rank, u.login].filter(Boolean).join(" · ")}</span>}
                          </span>
                        </div>
                      </td>
                      <td>
                        <span className="pill" style={plain ? { color: "var(--ink-2)", background: "var(--line-2)" } : { color: "var(--blue-ink)", background: "var(--blue-bg)" }}>
                          {u.role_label.slice(0, 1).toUpperCase() + u.role_label.slice(1)}
                        </span>
                        {plain && (
                          <div style={{ marginTop: 6 }}>
                            <select
                              className="sel"
                              aria-label={`Начальник: ${u.name}`}
                              value={u.chief_id ?? ""}
                              onChange={async (e) => {
                                try {
                                  await api.setUserChief(u.id, e.target.value ? Number(e.target.value) : null);
                                  done(`${u.name}: начальника змінено`);
                                } catch (err) {
                                  setError(err instanceof ApiError ? err.message : String(err));
                                }
                              }}
                            >
                              <option value="">начальник не вказаний</option>
                              {(rows ?? [])
                                .filter((c) => c.role === "chief" && !c.blocked)
                                .map((c) => (
                                  <option key={c.id} value={c.id}>
                                    начальник: {c.name}
                                  </option>
                                ))}
                            </select>
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={`pill ${u.blocked ? "err" : "ok"}`}>{u.blocked ? "Заблокований" : "Активний"}</span>
                      </td>
                      <td style={{ color: "var(--ink-2)" }}>{u.last_login ? when(u.last_login) : "ще не входив"}</td>
                      <td className="muted">{new Date(u.created_at).toLocaleDateString("uk-UA")}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <RowMenu
                          label={`Дії: ${u.name}`}
                          items={[
                            { label: "Змінити", icon: "edit", onClick: () => setDialog({ kind: "edit", user: u }) },
                            { label: "Новий пароль", icon: "lock", onClick: () => setDialog({ kind: "password", user: u }) },
                            { label: "Сеанси", icon: "user", onClick: () => setDialog({ kind: "sessions", user: u }) },
                            ...(self
                              ? []
                              : u.blocked
                                ? [{ label: "Розблокувати", icon: "user" as const, onClick: () => unblock(u) }]
                                : [{ label: "Заблокувати", icon: "lock" as const, onClick: () => setDialog({ kind: "block", user: u }), danger: true }]),
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
                {!shown.length && (
                  <tr>
                    <td colSpan={6} style={{ padding: 36, textAlign: "center", color: "var(--muted)" }}>
                      {q.trim() ? `Нікого не знайдено за запитом «${q.trim()}».` : "У цьому фільтрі нікого немає."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>
        )}
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Заблокований користувач не може увійти, але його дії лишаються в журналі. Видалити користувача не можна: так журнал завжди знає, хто що зробив.
        </p>
      </div>
      {dialog?.kind === "new" && <NewUserDialog onClose={() => setDialog(null)} onDone={(name) => done(`Користувача ${name} створено`)} />}
      {dialog?.kind === "edit" && <EditUserDialog user={dialog.user} onClose={() => setDialog(null)} onDone={(name) => done(`Зміни для ${name} збережено`)} />}
      {dialog?.kind === "password" && <PasswordDialog user={dialog.user} onClose={() => setDialog(null)} onDone={() => done(`Пароль для ${dialog.user.name} змінено`)} />}
      {dialog?.kind === "block" && <BlockDialog user={dialog.user} onClose={() => setDialog(null)} onDone={() => done(`${dialog.user.name} заблоковано, його сесії завершено`)} />}
      {dialog?.kind === "sessions" && <SessionsDialog user={dialog.user} onClose={() => setDialog(null)} />}
      {toast && <Toast text={toast} onDone={() => setToast(null)} />}
    </>
  );
}
