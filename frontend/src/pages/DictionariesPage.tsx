/* «Адміністрування» → «Довідники» (ADR-0008): the lists people pick from. A value is never deleted,
   only switched off: old documents keep showing it, new ones cannot pick it. */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type DictionaryItem, type DictionaryKind } from "../api";
import { AdminHeader } from "../components/AdminHeader";
import { Empty, Loading, SearchBox } from "../components/ui";
import { useLive } from "../live";

const CHANGES = new Set(["dictionary_added", "dictionary_changed"]);

export default function DictionariesPage() {
  const [kinds, setKinds] = useState<{ kind: DictionaryKind; label: string }[]>([]);
  const [kind, setKind] = useState<DictionaryKind>("classification");
  const [items, setItems] = useState<DictionaryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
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
    document.title = "Довідники — dilovod";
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

  const needle = query.trim().toLowerCase();
  const shown = (items ?? []).filter((i) => i.kind === kind && (!needle || i.name.toLowerCase().includes(needle)));
  const label = kinds.find((k) => k.kind === kind)?.label ?? "";

  return (
    <>
      <AdminHeader />
      <div className="content">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }} role="group" aria-label="Довідник">
          {kinds.map((k) => (
            <button key={k.kind} className={kind === k.kind ? "chip on" : "chip"} aria-pressed={kind === k.kind} onClick={() => setKind(k.kind)}>
              {k.label}
              <b>{(items ?? []).filter((i) => i.kind === k.kind && i.active).length}</b>
            </button>
          ))}
        </div>
        {error && (
          <div className="alert err" role="alert">
            <b>!</b>
            <span>{error}</span>
          </div>
        )}
        {!items && !error && <Loading />}
        {items && (
          <section className="card" style={{ overflow: "hidden" }}>
            <div className="card-head">
              <h2>{label}</h2>
              <SearchBox value={query} onChange={setQuery} placeholder="Пошук" label="Пошук у довіднику" width={260} />
            </div>
            <form onSubmit={add} style={{ display: "flex", gap: 10, padding: "0 20px 16px" }}>
              <input className="input" aria-label={`Нове значення: ${label}`} placeholder="Нове значення" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
              <button className="btn1" disabled={!name.trim()}>
                Додати
              </button>
            </form>
            {shown.length === 0 && <Empty icon="list" tone="grey" title={needle ? "Нічого не знайдено" : "Довідник порожній"} text={needle ? "Змініть пошук." : "Додайте перше значення вище."} />}
            {shown.map((i) => (
              <div className="prop" key={i.id} style={{ alignItems: "center", opacity: i.active ? 1 : 0.55 }}>
                {editing?.id === i.id ? (
                  <form
                    style={{ display: "flex", gap: 8, flex: 1 }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void change(i.id, { name: editing.name });
                    }}
                  >
                    <input className="input" aria-label="Нова назва" autoFocus value={editing.name} maxLength={200} onChange={(e) => setEditing({ id: i.id, name: e.target.value })} />
                    <button className="btn1 small">Зберегти</button>
                    <button type="button" className="btn2 small" onClick={() => setEditing(null)}>
                      Скасувати
                    </button>
                  </form>
                ) : (
                  <>
                    <div className="txt" style={{ flex: 1 }}>
                      {i.name}
                      {!i.active && <span style={{ marginLeft: 8, color: "var(--muted)", fontSize: 13 }}>вимкнено</span>}
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button className="btn2 small" onClick={() => setEditing({ id: i.id, name: i.name })}>
                        Змінити
                      </button>
                      <button className="btn2 small" onClick={() => void change(i.id, { active: !i.active })}>
                        {i.active ? "Вимкнути" : "Увімкнути"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </section>
        )}
      </div>
    </>
  );
}
