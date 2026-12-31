/* Whose documents to show: everybody, or several people picked in a list with a search
   (first-trial.md, rule 5). Nothing changes until «Показати»; Esc or a click outside leaves it as it was. */
import { useEffect, useRef, useState } from "react";
import type { PersonPick } from "../api";
import { peopleCount } from "../lib";
import { SearchBox } from "./ui";

export function PeopleFilter({ people, value, onChange, all = "Усі люди" }: { people: PersonPick[]; value: number[]; onChange: (ids: number[]) => void; all?: string }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [q, setQ] = useState("");
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const offered = people.filter((p) => p.role !== "superchief");
  const found = offered.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  useEffect(() => {
    if (!open) return;
    wrap.current?.querySelector("input")?.focus();
    const away = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const show = (ids: number[]) => {
    onChange(ids);
    close();
  };
  const turn = (id: number) => setDraft((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]));
  const said = value.length ? ((value.length === 1 && offered.find((p) => p.id === value[0])?.name) || peopleCount(value.length)) : all;
  return (
    <div
      className="people-filter"
      ref={wrap}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        close();
      }}
    >
      <button
        type="button"
        ref={button}
        className="input sel"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Люди: ${said}`}
        onClick={() => {
          setDraft(value);
          setQ("");
          setOpen(!open);
        }}
      >
        {said}
      </button>
      {open && (
        <form
          className="menu pop-down"
          role="dialog"
          aria-label="Люди"
          onSubmit={(e) => {
            e.preventDefault();
            show(draft);
          }}
        >
          <SearchBox value={q} onChange={setQ} placeholder="Прізвище" label="Пошук людини" width={400} />
          <ul>
            {found.map((p) => (
              <li key={p.id}>
                <label>
                  <input type="checkbox" checked={draft.includes(p.id)} onChange={() => turn(p.id)} />
                  {p.name}
                </label>
              </li>
            ))}
            {!found.length && <li className="muted">За «{q}» нікого немає.</li>}
          </ul>
          <footer>
            <button type="button" className="btn2" disabled={!draft.length && !value.length} onClick={() => show([])}>
              {all}
            </button>
            <button type="submit" className="btn1">
              Показати{draft.length > 0 && ` (${draft.length})`}
            </button>
          </footer>
        </form>
      )}
    </div>
  );
}
