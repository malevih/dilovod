/* «Адміністрування» → «Пропозиції» (1.7.0): what people want changed, the newest first. The стан is
   for the admin himself: the author is not told (Дмитрий 13.11). The shared table; the whole text
   in a card (stages4-7.md, rule 17). */
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError, type Proposal, type ProposalStatus } from "../api";
import { AdminHeader } from "../components/AdminHeader";
import { DataTable } from "../components/DataTable";
import { Empty, Loading, Modal } from "../components/ui";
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
  const [open, setOpen] = useState<Proposal | null>(null);

  const load = useCallback(() => {
    api.proposals().then(
      (r) => {
        setRows(r);
        setError(null);
      },
      (e) => setError(e instanceof ApiError ? e.message : String(e)),
    );
  }, []);
  useEffect(() => {
    document.title = "Пропозиції — Діловод";
    load();
  }, [load]);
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
      setOpen((o) => (o?.id === id ? saved : o));
      window.dispatchEvent(new Event("dilovod:attention")); // the number on the tab and in the menu
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  };

  const status = (p: Proposal) => (
    <select aria-label={`Стан пропозиції від ${p.author}`} value={p.status} onClick={(e) => e.stopPropagation()} onChange={(e) => void change(p.id, e.target.value as ProposalStatus)}>
      {STATUSES.map((s) => (
        <option key={s.id} value={s.id}>
          {s.label}
        </option>
      ))}
    </select>
  );
  return (
    <>
      <AdminHeader />
      <div className="content">
        {error && <p className="error" role="alert">{error}</p>}
        {!rows && !error && <Loading />}
        {rows && rows.length === 0 && <Empty icon="bulb" title="Пропозицій ще немає" text="Їх надсилають у меню під своїм ім'ям: «Запропонувати зміну»." />}
        {rows && rows.length > 0 && (
          <DataTable
            title="Пропозиції"
            right={
              <select aria-label="Стан" value={filter} onChange={(e) => setFilter(e.target.value as ProposalStatus | "")}>
                <option value="">Усі {rows.length}</option>
                {STATUSES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.chip} {counts[s.id] ?? 0}
                  </option>
                ))}
              </select>
            }
            rows={shown}
            rowKey={(p) => p.id}
            match={(p) => `${p.author} ${p.text}`}
            placeholder="Текст або автор"
            searchLabel="Пошук пропозицій"
            initialSort={{ key: "at", dir: -1 }}
            onRow={setOpen}
            rowClass={(p) => (p.status === "done" || p.status === "rejected" ? "done" : undefined)}
            empty="З таким станом пропозицій немає."
            columns={[
              { key: "at", label: "Коли", render: (p) => when(p.created_at), sort: (p) => p.created_at },
              { key: "author", label: "Хто", render: (p) => p.author, sort: (p) => p.author },
              { key: "text", label: "Пропозиція", render: (p) => <span className="cut">{p.text}</span> },
              { key: "status", label: "Стан", render: status, sort: (p) => STATUSES.findIndex((s) => s.id === p.status) },
            ]}
          />
        )}
      </div>
      {open && (
        <Modal title={`Пропозиція від ${open.author}`} subtitle={when(open.created_at)} width={640} onClose={() => setOpen(null)}>
          <p className="proposal-text">{open.text}</p>
          <label className="who-select">
            <span className="muted">Стан</span>
            {status(open)}
          </label>
        </Modal>
      )}
    </>
  );
}
