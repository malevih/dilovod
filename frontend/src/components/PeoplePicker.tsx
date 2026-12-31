/* People by surname, as many as needed (redesign.md, rules 1–2): the chosen ones are in the box
   itself, each with ✕; the list opens on focus. ↑↓ move, Enter adds, Backspace in the empty box
   takes the last one off, Esc closes the list (not the dialog around it). */
import { useEffect, useRef, useState } from "react";
import type { PersonPick } from "../api";
import { ClearButton, Icon } from "./ui";

const ROLE: Record<string, string> = { superchief: "суперначальник", chief: "начальник", user: "співробітник" };
export function PeoplePicker({
  people,
  chosen,
  onChange,
  single = false, // one at most: the next one picked takes the place of the first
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
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const text = q.trim().toLowerCase();
  const found = people
    .filter((p) => p.name.toLowerCase().includes(text) && !chosen.some((c) => c.id === p.id))
    .sort((a, b) => Number(a.role === "user") - Number(b.role === "user")); // начальники first
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const add = (p: PersonPick) => {
    // one співробітник at most: the виконавець; the next one takes his place (first-trial.md, rule 18)
    onChange(single ? [p] : [...chosen.filter((c) => p.role !== "user" || c.role !== "user"), p]);
    setQ("");
    setAt(0);
    if (single || p.role === "user") setOpen(false); // it would cover the deadline (rule 16)
    input.current?.focus();
  };
  return (
    <div className="people" ref={box}>
      <div className={open ? "people-box open" : "people-box"} onClick={() => input.current?.focus()}>
        <Icon name="search" size={16} />
        <ul aria-label={`Вибрано: ${label}`}>
          {chosen.map((p) => (
            <li key={p.id}>
              {p.name}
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
          placeholder={chosen.length ? (single ? "Замінити…" : "Додати ще…") : "Прізвище"}
          aria-label={label}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          autoComplete="off"
        />
        {q && <ClearButton label="Очистити пошук" onClick={() => setQ("")} />}
      </div>
      {open && (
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
