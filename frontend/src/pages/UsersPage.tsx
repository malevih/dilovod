/* «Користувачі» (admin only): search, filter, sort, create, name and role, начальник, «Звірка»
   (stages4-7.md, rule 13), new password, sessions, block / unblock — on the shared table (rule 17). */
import { AdminHeader } from "../components/AdminHeader";
import { useCallback, useEffect, useState } from "react";
import { useLive } from "../live";
import { api, ApiError, type User, type UserRow } from "../api";
import { BlockDialog, EditUserDialog, NewUserDialog, PasswordDialog } from "../components/UserDialogs";
import { SessionsDialog } from "../components/Sessions";
import { DataTable } from "../components/DataTable";
import { Icon, Loading, RowMenu, Toast } from "../components/ui";
import { when } from "../lib";

type Filter = "all" | "active" | "blocked";
const FILTERS: [Filter, string][] = [
  ["all", "Усі"],
  ["active", "Активні"],
  ["blocked", "Заблоковані"],
];
const fits = (u: UserRow, f: Filter) => f === "all" || (f === "blocked") === u.blocked;
const fullName = (u: UserRow) => (u.last_name ? `${u.last_name} ${u.first_name}` : u.login);
/** «—», «усе», or the id of the начальник whose відділ */
const reconcileOf = (u: UserRow) => (u.reconcile_all ? "all" : u.reconcile_chief_id ? String(u.reconcile_chief_id) : "");

export default function UsersPage({ me }: { me: User }) {
  const [rows, setRows] = useState<UserRow[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [dialog, setDialog] = useState<{ kind: "new" } | { kind: "edit" | "password" | "block" | "sessions"; user: UserRow } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(() => {
    api.users().then(setRows, (e) => setError(e instanceof ApiError ? e.message : String(e)));
  }, []);
  useEffect(() => {
    document.title = "Користувачі — Діловод";
    load();
  }, [load]);
  useLive((e) => e.action.startsWith("user_"), load); // another admin's change (ADR-0032)
  const chiefs = (rows ?? []).filter((c) => c.role === "chief" && !c.blocked);
  const change = async (call: Promise<unknown>, text: string) => {
    try {
      await call;
      done(text);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
  };

  const done = (text: string) => {
    setDialog(null);
    setToast(text);
    load();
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
        {error && <p className="error" role="alert">{error}</p>}
        {!rows && !error && <Loading />}
        {rows && (
          <DataTable
            title="Користувачі"
            right={
              <label className="who-select">
                <span className="muted">Показати</span>
                <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
                  {FILTERS.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l} {rows.filter((u) => fits(u, v)).length}
                    </option>
                  ))}
                </select>
              </label>
            }
            rows={rows.filter((u) => fits(u, filter))}
            rowKey={(u) => u.id}
            match={(u) => `${u.login} ${u.last_name} ${u.first_name}`}
            placeholder="Прізвище або логін"
            searchLabel="Пошук користувачів"
            initialSort={{ key: "name", dir: 1 }}
            rowClass={(u) => (u.blocked ? "done" : undefined)}
            empty="Нікого немає."
            columns={[
              {
                key: "name",
                label: "Користувач",
                sort: (u) => fullName(u).toLowerCase(),
                render: (u) => (
                  <span className="cut" title={[u.rank, u.login].filter(Boolean).join(" · ")}>
                    <b>{fullName(u)}</b>
                    {u.id === me.id && <span className="muted"> (ви)</span>}
                    <span className="muted"> · {u.login}</span>
                  </span>
                ),
              },
              { key: "role", label: "Роль", render: (u) => u.role_label, sort: (u) => u.role_label },
              {
                key: "chief",
                label: "Начальник",
                sort: (u) => chiefs.find((c) => c.id === u.chief_id)?.name ?? "",
                render: (u) =>
                  u.role === "user" ? (
                    <select
                      aria-label={`Начальник: ${u.name}`}
                      value={u.chief_id ?? ""}
                      onChange={(e) => change(api.setUserChief(u.id, e.target.value ? Number(e.target.value) : null), `${u.name}: начальника змінено`)}
                    >
                      <option value="">—</option>
                      {chiefs.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="muted">—</span>
                  ),
              },
              {
                key: "reconcile",
                label: "Звірка",
                sort: reconcileOf,
                render: (u) =>
                  u.role === "admin" ? (
                    <span className="muted">—</span>
                  ) : (
                    <select
                      aria-label={`Звірка: ${u.name}`}
                      value={reconcileOf(u)}
                      onChange={(e) => {
                        const v = e.target.value;
                        change(api.setReconcile(u.id, v === "all", v && v !== "all" ? Number(v) : null), `${u.name}: звірку змінено`);
                      }}
                    >
                      <option value="">—</option>
                      <option value="all">усе</option>
                      {chiefs.map((c) => (
                        <option key={c.id} value={c.id}>
                          відділ {c.name}
                        </option>
                      ))}
                    </select>
                  ),
              },
              { key: "state", label: "Стан", render: (u) => (u.blocked ? "Заблокований" : "Активний"), sort: (u) => Number(u.blocked) },
              { key: "last", label: "Останній вхід", render: (u) => (u.last_login ? when(u.last_login) : <span className="muted">ще не входив</span>), sort: (u) => u.last_login ?? "" },
              {
                key: "menu",
                label: "",
                align: "right",
                render: (u) => (
                  <RowMenu
                    label={`Дії: ${u.name}`}
                    items={[
                      { label: "Змінити", icon: "edit", onClick: () => setDialog({ kind: "edit", user: u }) },
                      { label: "Новий пароль", icon: "lock", onClick: () => setDialog({ kind: "password", user: u }) },
                      { label: "Сеанси", icon: "user", onClick: () => setDialog({ kind: "sessions", user: u }) },
                      ...(u.id === me.id
                        ? []
                        : u.blocked
                          ? [{ label: "Розблокувати", icon: "user" as const, onClick: () => change(api.unblock(u.id), `${u.name} знову може входити`) }]
                          : [{ label: "Заблокувати", icon: "lock" as const, onClick: () => setDialog({ kind: "block", user: u }), danger: true }]),
                    ]}
                  />
                ),
              },
            ]}
          />
        )}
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
