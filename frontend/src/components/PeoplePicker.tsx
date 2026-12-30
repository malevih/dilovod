/* People by surname, added one by one; the chosen ones in a list with ✕ (stage1-shell.md, rule 14).
   ↑↓ move through what was found, Enter adds, Esc closes the list (not the dialog around it). */
import { useState } from "react";
import type { PersonPick } from "../api";
import { ClearButton } from "./ui";

const ROLE: Record<string, string> = { superchief: "суперначальник", chief: "начальник", user: "співробітник" };

export function PeoplePicker({
  people,
  chosen,
  onChange,
  single = false,
  label,
  id,
}: {
  people: PersonPick[];
  chosen: PersonPick[];
  onChange: (p: PersonPick[]) => void;
  single?: boolean;
  label: string;
  id?: string;
}) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const text = q.trim().toLowerCase();
  const found = text ? people.filter((p) => p.name.toLowerCase().startsWith(text) && !chosen.some((c) => c.id === p.id)).slice(0, 8) : [];
  const add = (p: PersonPick) => {
    onChange(single ? [p] : [...chosen, p]);
    setQ("");
    setAt(0);
  };
  return (
    <div className="people">
      {chosen.length > 0 && (
        <ul className="people-chosen" aria-label={`Вибрано: ${label}`}>
          {chosen.map((p) => (
            <li key={p.id}>
              {p.name}
              <ClearButton label={`Прибрати ${p.name}`} onClick={() => onChange(chosen.filter((x) => x.id !== p.id))} />
            </li>
          ))}
        </ul>
      )}
      {!(single && chosen.length) && (
        <div style={{ position: "relative" }}>
          <input
            id={id}
            className="input"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            onKeyDown={(e) => {
              if (!found.length) return;
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setAt((i) => (i + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
              } else if (e.key === "Enter") {
                e.preventDefault(); // adds the person, does not submit the form
                e.stopPropagation();
                add(found[Math.min(at, found.length - 1)]);
              } else if (e.key === "Escape") {
                e.stopPropagation();
                setQ("");
              }
            }}
            placeholder="Почніть вводити прізвище…"
            aria-label={label}
            role="combobox"
            aria-expanded={found.length > 0}
            aria-autocomplete="list"
            autoComplete="off"
          />
          {found.length > 0 && (
            <div className="menu pop-down" role="listbox" style={{ top: 48, left: 0, right: "auto", width: 320 }}>
              {found.map((p, i) => (
                <button type="button" role="option" aria-selected={i === at} className={i === at ? "on" : undefined} key={p.id} onMouseDown={(e) => e.preventDefault()} onClick={() => add(p)}>
                  {p.name} <span className="muted">{ROLE[p.role]}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
