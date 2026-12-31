/* «Активні сеанси» (1.6.2, ADR-0034): where a person is signed in, and «Завершити».
   Mine on «Мої сеанси»; anybody's for the admin from «Користувачі» → «Сеанси». */
import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type LoginSession, type Role } from "../api";
import { useConfirm } from "./Confirm";
import { Loading, Modal, Toast } from "./ui";
import { useLive } from "../live";
import { limitsText, when } from "../lib";

/** ``userId``: the admin looks at this person; without it — my own sessions. */
export function SessionList({ userId, name }: { userId?: number; name?: string }) {
  const [rows, setRows] = useState<LoginSession[] | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const confirm = useConfirm();
  const mine = userId === undefined;

  const load = useCallback(() => {
    api.sessions(userId).then(
      (r) => {
        setRows(r);
        setError("");
      },
      (e) => setError(e instanceof ApiError ? e.message : String(e)),
    );
  }, [userId]);
  useEffect(load, [load]);
  useLive((e) => e.action === "session_closed", load); // another admin's «Завершити»

  const act = async (run: () => Promise<unknown>, done: string) => {
    try {
      await run();
      setToast(done);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
    load();
  };

  const closeOne = async (s: LoginSession) => {
    const yes = await confirm({
      title: `Завершити сеанс «${s.device}»?`,
      text: "У тому браузері відкриється сторінка входу. Те, що там не збережено, пропаде.",
      action: "Завершити",
      danger: true,
    });
    if (yes) await act(() => api.closeSession(s.id, userId), "Сеанс завершено");
  };

  const closeMany = async () => {
    const yes = await confirm({
      title: mine ? "Завершити всі інші сеанси?" : `Завершити всі сеанси: ${name}?`,
      text: mine
        ? "Цей браузер лишиться в системі, в усіх інших відкриється сторінка входу."
        : "У всіх його браузерах відкриється сторінка входу. Увійти знову він зможе одразу.",
      action: "Завершити",
      danger: true,
    });
    if (!yes) return;
    await act(() => (userId === undefined ? api.closeOtherSessions() : api.closeAllSessions(userId)), "Сеанси завершено");
  };

  const closable = mine ? (rows ?? []).filter((s) => !s.current).length : (rows ?? []).length;
  return (
    <>
      {error && (
        <div className="alert err" role="alert">
          <b>!</b>
          <span>{error}</span>
        </div>
      )}
      {!rows && !error && <Loading />}
      {rows && (
        <section className="card" style={{ overflow: "hidden" }}>
          <table className="tbl">
            <thead>
              <tr>
                <th>Браузер</th>
                <th>Вхід</th>
                <th>Остання дія</th>
                <th style={{ textAlign: "right" }}>
                  {closable > 0 && (
                    <button type="button" className="btn2" onClick={closeMany}>
                      {mine ? "Завершити всі інші" : "Завершити всі"}
                    </button>
                  )}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <td>
                    <b>{s.device}</b>
                    {s.ip && <span className="muted" style={{ fontSize: "var(--fs-s)" }}> · {s.ip}</span>}
                    {s.ip_changed && (
                      <span className="pill warn" style={{ marginLeft: 6 }} title="Запит з іншої адреси">
                        ⚠ {s.other_ip ?? "—"}
                      </span>
                    )}
                  </td>
                  <td style={{ color: "var(--ink-2)" }}>{when(s.started_at)}</td>
                  <td style={{ color: "var(--ink-2)" }}>{when(s.last_seen_at)}</td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    {s.current ? (
                      <span className="pill ok">Цей браузер</span>
                    ) : (
                      <button type="button" className="btn2" onClick={() => closeOne(s)} aria-label={`Завершити сеанс ${s.device}, вхід ${when(s.started_at)}`}>
                        Завершити
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={4} style={{ padding: 36, textAlign: "center", color: "var(--ink-2)" }}>
                    Зараз {mine ? "ви ніде" : "ніде"} не в системі.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}
      {toast && <Toast text={toast} onDone={() => setToast(null)} />}
    </>
  );
}

/** The admin's window from «Користувачі» → «⋯» → «Сеанси». */
export function SessionsDialog({ user, onClose }: { user: { id: number; name: string; role: Role }; onClose: () => void }) {
  return (
    <Modal title={`Сеанси: ${user.name}`} subtitle={limitsText(user.role)} width={760} onClose={onClose}>
      <SessionList userId={user.id} name={user.name} />
    </Modal>
  );
}
