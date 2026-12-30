/* People by surname, as many as needed (redesign.md, rules 1–2): the chosen ones are in the box
   itself, each with ✕; the list opens on focus. ↑↓ move, Enter adds, Backspace in the empty box
   takes the last one off, Esc closes the list (not the dialog around it). */
import { useEffect, useRef, useState } from "react";
import type { PersonPick } from "../api";
import { ClearButton, Icon } from "./ui";

const ROLE: Record<string, string> = { superchief: "суперначальник", chief: "начальник", user: "співробітник" };
/** «головний» for the first employee, «помічник» for the rest; начальники are equal. */
const part = (p: PersonPick, i: number) => (p.role !== "user" ? "" : i ? "помічник" : "головний");

export function PeoplePicker({
  people,
  chosen,
  onChange,
  single = false,
  parts = false,
  label,
  id,
}: {
  people: PersonPick[];
  chosen: PersonPick[];
  onChange: (p: PersonPick[]) => void;
  single?: boolean;
  /** say who of them is the main one */
  parts?: boolean;
  label: string;
  id?: string;
}) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const text = q.trim().toLowerCase();
  const found = single && chosen.length ? [] : people.filter((p) => p.name.toLowerCase().includes(text) && !chosen.some((c) => c.id === p.id));
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const add = (p: PersonPick) => {
    onChange(single ? [p] : [...chosen, p]);
    setQ("");
    setAt(0);
    if (single) setOpen(false);
    input.current?.focus();
  };
  return (
    <div className="people" ref={box}>
      <div className={open ? "people-box open" : "people-box"} onClick={() => input.current?.focus()}>
        <Icon name="search" size={16} />
        <ul aria-label={`Вибрано: ${label}`}>
          {chosen.map((p, i) => (
            <li key={p.id} className={parts && part(p, i) === "головний" ? "main-one" : undefined}>
              {p.name}
              {parts && part(p, i) && <small>{part(p, i)}</small>}
              <ClearButton label={`Прибрати ${p.name}`} onClick={() => onChange(chosen.filter((x) => x.id !== p.id))} />
            </li>
          ))}
        </ul>
        <input
          ref={input}
          id={id}
          value={q}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setQ(e.target.value);
            setAt(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Tab") setOpen(false);
            if (e.key === "Backspace" && !q && chosen.length) onChange(chosen.slice(0, -1));
            if (e.key === "Escape" && open) {
              e.stopPropagation();
              setOpen(false);
              setQ("");
            }
            if (!open || !found.length) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setAt((i) => (i + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
            } else if (e.key === "Enter" && (q || at || !chosen.length)) {
              // adds the person, does not submit the form; on an untouched box it submits
              e.preventDefault();
              e.stopPropagation();
              add(found[Math.min(at, found.length - 1)]);
            }
          }}
          placeholder={chosen.length ? (single ? "" : "Додати ще…") : "Прізвище"}
          aria-label={label}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          autoComplete="off"
        />
        {q && <ClearButton label="Очистити пошук" onClick={() => setQ("")} />}
      </div>
      {open && !(single && chosen.length > 0) && (
        <div className="menu pop-down" role="listbox">
          {found.map((p, i) => (
            <button type="button" role="option" aria-selected={i === at} className={i === at ? "on" : undefined} key={p.id} onMouseDown={(e) => e.preventDefault()} onClick={() => add(p)}>
              <b>{p.name}</b> <span className="muted">{ROLE[p.role]}</span>
              {p.role === "user" && <span className="muted load">{p.load} в роботі</span>}
            </button>
          ))}
          {!found.length && <p className="muted">{text ? `За «${q}» нікого немає.` : "Більше нікого додати."}</p>}
        </div>
      )}
    </div>
  );
}
