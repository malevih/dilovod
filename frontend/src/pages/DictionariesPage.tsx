/* «Адміністрування» → «Грифи і списки» (ADR-0008): all the lists people pick from. A value is never deleted,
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
  const [items, setItems] = useState<DictionaryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);

  const say = (e: unknown) => setError(e instanceof ApiError ? e.message : String(e));
  const load = useCallback(() => {
    api.dictionaries(true).then((r) => {
      setItems(r);
      setError(null);
    }, say);
  }, []);
  useEffect(() => {
    document.title = "Грифи і списки — Діловод";
    api.dictionaryKinds().then(setKinds, say);
    load();
  }, [load]);
  useLive((e) => CHANGES.has(e.action), load);

  const add = async (kind: DictionaryKind, name: string) => {
    try {
      await api.addDictionaryItem(kind, name);
      load(); // the server's order: numbers as numbers (ADR-0004)
      return true;
    } catch (err) {
      say(err);
      return false; // what was typed stays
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

  return (
    <>
      <AdminHeader />
      <div className="content">
        {error && <p className="error" role="alert">{error}</p>}
        {!items && !error && <Loading />}
        {items && (
          <div className="lists">
            {kinds.map(({ kind, label }) => (
            <section key={kind} aria-label={label}>
            <NewItem label={label} onAdd={(name) => add(kind, name)} />
            <DataTable
              title={label}
              rows={items.filter((i) => i.kind === kind)}
              rowKey={(i) => i.id}
              match={(i) => i.name}
              placeholder="Назва"
              searchLabel={`Пошук: ${label.toLowerCase()}`}
              initialSort={{ key: "name", dir: 1 }}
              rowClass={(i) => (i.active ? undefined : "done")}
              empty="Порожньо. Додайте перше значення вище."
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
                      <span className="cut">
                        {i.name}
                        {!i.active && " (вимкнено)"}
                      </span>
                    ),
                },
                {
                  key: "do",
                  label: "",
                  width: 214,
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
            </section>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function NewItem({ label, onAdd }: { label: string; onAdd: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await onAdd(name)) setName("");
  };
  return (
    <form onSubmit={submit} className="card add-row">
      <TextField aria-label={`Нове значення: ${label}`} placeholder={`Додати: ${label.toLowerCase()}`} value={name} maxLength={200} onChange={setName} clearLabel="Очистити" />
      <button className="btn1" disabled={!name.trim()}>
        Додати ↵
      </button>
    </form>
  );
}
