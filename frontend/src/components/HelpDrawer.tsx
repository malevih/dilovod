/* «Довідка» from the user's menu or F1 (redesign.md, rule 13): over the page, on the right, with a
   search; the work under it stays as it is. */
import { isValidElement, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { PEOPLE } from "../help/content";
import { NothingFound } from "./DataTable";
import { Icon, SearchBox } from "./ui";

/** The words of a piece of the help, to search in. */
function words(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(words).join(" ");
  return isValidElement<{ children?: ReactNode }>(node) ? words(node.props.children) : "";
}
const TEXTS = new Map(PEOPLE.map((s) => [s.id, `${s.title} ${words(s.body)}`.toLowerCase()]));

export function HelpDrawer({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    box.current?.querySelector("input")?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("keydown", esc);
      opener?.focus?.();
    };
  }, [onClose]);
  const text = q.trim().toLowerCase();
  const found = PEOPLE.filter((s) => TEXTS.get(s.id)?.includes(text));
  return (
    <div className="over">
      <div className="over-bg" onClick={onClose} aria-hidden="true" />
      <aside className="help-drawer" role="dialog" aria-modal="true" aria-label="Довідка" ref={box}>
        <header>
          <h2>Довідка</h2>
          <button type="button" className="x" onClick={onClose} aria-label="Закрити">
            <Icon name="x" size={16} />
          </button>
        </header>
        <SearchBox value={q} onChange={setQ} placeholder="Що ви шукаєте?" label="Пошук у довідці" width={2000} />
        <div className="help-list">
          {found.map((s) => {
            const shown = open === s.id || found.length === 1;
            return (
              <section key={s.id}>
                <button type="button" aria-expanded={shown} onClick={() => setOpen(shown ? null : s.id)}>
                  {s.title}
                  <span aria-hidden="true">{shown ? "–" : "+"}</span>
                </button>
                {shown && <div className="help">{s.body}</div>}
              </section>
            );
          })}
          {!found.length && (
            <div className="table-empty">
              <NothingFound q={q} onClear={() => setQ("")} />
            </div>
          )}
        </div>
        <Link to="/dovidka" onClick={onClose}>
          Відкрити на всю сторінку
        </Link>
      </aside>
    </div>
  );
}
