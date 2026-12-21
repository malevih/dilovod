/* «Адміністрування» → «Пропозиції» (1.7.0): what people want changed, the newest first. The стан is
   for the admin himself: the author is not told (Дмитрий 13.11). */
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError, type Proposal, type ProposalStatus } from "../api";
import { AdminHeader } from "../components/AdminHeader";
import { Empty, Loading } from "../components/ui";
import { when } from "../lib";
import { useLive } from "../live";

const STATUSES: { id: ProposalStatus; label: string; chip: string }[] = [
  { id: "new", label: "Нова", chip: "Нові" },
  { id: "accepted", label: "Прийнято", chip: "Прийнято" },
  { id: "done", label: "Зроблено", chip: "Зроблено" },
  { id: "rejected", label: "Відхилено", chip: "Відхилено" },
];

export default function ProposalsPage() {
  const [rows, setRows] = useState<Proposal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ProposalStatus | "">("");

  const load = useCallback(() => {
    api.proposals().then(
      (r) => {
        setRows(r);
        setError(null);
      },
      (e) => setError(e instanceof ApiError ? e.message : String(e)),
    );
  }, []);
  useEffect(load, [load]);
  useLive((e) => e.action === "proposal_sent" || e.action === "proposal_changed", load);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of rows ?? []) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }, [rows]);
  const shown = (rows ?? []).filter((r) => !filter || r.status === filter);

  const change = async (id: number, status: ProposalStatus) => {
    try {
      const saved = await api.setProposalStatus(id, status);
      setRows((all) => (all ?? []).map((r) => (r.id === id ? saved : r)));
      window.dispatchEvent(new Event("dilovod:attention")); // the number on the tab and in the menu
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  };

  return (
    <>
      <AdminHeader />
      <div className="content">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }} role="group" aria-label="Стан">
          <button className={filter === "" ? "chip on" : "chip"} aria-pressed={filter === ""} onClick={() => setFilter("")}>
            Усі
          </button>
          {STATUSES.map((s) => (
            <button key={s.id} className={filter === s.id ? "chip on" : "chip"} aria-pressed={filter === s.id} onClick={() => setFilter(s.id)}>
              {s.chip}
              {counts[s.id] ? <b>{counts[s.id]}</b> : null}
            </button>
          ))}
        </div>
        {error && (
          <div className="alert err" role="alert">
            <b>!</b>
            <span>{error}</span>
          </div>
        )}
        {!rows && !error && <Loading />}
        {rows && rows.length === 0 && (
          <Empty icon="bulb" tone="grey" title="Пропозицій ще немає" text="Їх надсилають кнопкою «Пропозиції» в меню." />
        )}
        {rows && rows.length > 0 && (
          <section className="card" style={{ overflow: "hidden" }}>
            <div className="card-head">
              <h2>Пропозиції користувачів</h2>
            </div>
            {shown.map((p) => (
              <div className="prop" key={p.id}>
                <div>
                  <div className="meta">
                    {when(p.created_at)} · {p.author}
                  </div>
                  <div className="txt">{p.text}</div>
                </div>
                <select className="sel full" aria-label={`Стан пропозиції від ${p.author}`} value={p.status} onChange={(e) => void change(p.id, e.target.value as ProposalStatus)}>
                  {STATUSES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
            {shown.length === 0 && (
              <div className="prop" style={{ display: "block", textAlign: "center", color: "var(--muted)" }}>
                З таким станом пропозицій немає.
              </div>
            )}
          </section>
        )}
      </div>
    </>
  );
}
