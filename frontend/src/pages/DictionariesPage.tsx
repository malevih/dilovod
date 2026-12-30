/* «Адміністрування» → «Довідники» (ADR-0008): the lists people pick from. A value is never deleted,
   only switched off: old documents keep showing it, new ones cannot pick it. The shared table
   (stages4-7.md, rule 17). */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type DictionaryItem, type DictionaryKind } from "../api";
import { AdminHeader } from "../components/AdminHeader";
import { DataTable } from "../components/DataTable";
import { TextField } from "../components/form";
import { Loading } from "../components/ui";
import { useLive } from "../live";

const CHANGES = new Set(["dictionary_added", "dictionary_changed"]);

export default function DictionariesPage() {
  const [kinds, setKinds] = useState<{ kind: DictionaryKind; label: string }[]>([]);
  const [kind, setKind] = useState<DictionaryKind>("classification");
  const [items, setItems] = useState<DictionaryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);

  const say = (e: unknown) => setError(e instanceof ApiError ? e.message : String(e));
  const load = useCallback(() => {
    api.dictionaries(true).then((r) => {
      setItems(r);
      setError(null);
    }, say);
  }, []);
  useEffect(() => {
    document.title = "Довідники — Діловод";
    api.dictionaryKinds().then(setKinds, say);
    load();
  }, [load]);
  useLive((e) => CHANGES.has(e.action), load);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.addDictionaryItem(kind, name);
      setName("");
      load(); // the server's order: numbers as numbers (ADR-0004)
    } catch (err) {
      say(err);
    }
  };
  const change = async (id: number, c: { name?: string; active?: boolean }) => {
    try {
      await api.changeDictionaryItem(id, c);
      setEditing(null);
      load();
    } catch (err) {
      say(err);
    }
  };

  const shown = (items ?? []).filter((i) => i.kind === kind);
  const label = kinds.find((k) => k.kind === kind)?.label ?? "";

  return (
    <>
      <AdminHeader />
      <div className="content">
        {error && <p className="error" role="alert">{error}</p>}
        {!items && !error && <Loading />}
        {items && (
          <>
            <form onSubmit={add} className="card add-row">
              <TextField aria-label={`Нове значення: ${label}`} placeholder={`Нове значення: ${label.toLowerCase()}`} value={name} maxLength={200} onChange={setName} clearLabel="Очистити" />
              <button className="btn1" disabled={!name.trim()}>
                Додати ↵
              </button>
            </form>
            <DataTable
              key={kind}
              title={label}
              right={
                <select aria-label="Довідник" value={kind} onChange={(e) => setKind(e.target.value as DictionaryKind)}>
                  {kinds.map((k) => (
                    <option key={k.kind} value={k.kind}>
                      {k.label} {items.filter((i) => i.kind === k.kind && i.active).length}
                    </option>
                  ))}
                </select>
              }
              rows={shown}
              rowKey={(i) => i.id}
              match={(i) => i.name}
              placeholder="Назва"
              searchLabel="Пошук у довіднику"
              initialSort={{ key: "name", dir: 1 }}
              rowClass={(i) => (i.active ? undefined : "done")}
              empty="Довідник порожній. Додайте перше значення вище."
              columns={[
                {
                  key: "name",
                  label: "Назва",
                  sort: (i) => i.name.toLowerCase(),
                  render: (i) =>
                    editing?.id === i.id ? (
                      <form
                        className="inline-edit"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void change(i.id, { name: editing.name });
                        }}
                        onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setEditing(null))}
                      >
                        <TextField aria-label="Нова назва" autoFocus value={editing.name} maxLength={200} onChange={(v) => setEditing({ id: i.id, name: v })} />
                        <button className="btn1 small">Зберегти ↵</button>
                      </form>
                    ) : (
                      <span className="cut">{i.name}</span>
                    ),
                },
                { key: "state", label: "Стан", render: (i) => (i.active ? "увімкнено" : "вимкнено"), sort: (i) => Number(!i.active) },
                {
                  key: "do",
                  label: "",
                  align: "right",
                  render: (i) => (
                    <span className="row-actions">
                      <button className="btn2 small" onClick={() => setEditing({ id: i.id, name: i.name })}>
                        Змінити
                      </button>
                      <button className="btn2 small" onClick={() => void change(i.id, { active: !i.active })}>
                        {i.active ? "Вимкнути" : "Увімкнути"}
                      </button>
                    </span>
                  ),
                },
              ]}
            />
          </>
        )}
      </div>
    </>
  );
}
