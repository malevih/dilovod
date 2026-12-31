/* Ctrl+K (live.md, rules 6–7): one search over documents, people and справи, from any page. Empty,
   it answers «що робити?»: what waits for this person, the most pressing first. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, type CaseRow, type Doc, type PersonPick, type User } from "../api";
import { docNo, lateDoc } from "../lib";
import { State } from "./doc";
import { useNewest } from "./hooks";
import { useShowDoc } from "./ShowDoc";
import { Icon } from "./ui";

const WAITING = 6;
type Found = { key: string; group: string; text: string; side: React.ReactNode; go: () => void };

/** The button in the header and the window it opens. */
export function Finder({ user }: { user: User }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.code !== "KeyK") return;
      e.preventDefault(); // the browser's own address search
      if (!document.querySelector(".dialog, [role=alertdialog]")) setOpen((o) => !o); // a form in front stays in front
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  return (
    <>
      <button type="button" className="find-button" aria-label="Пошук" title="Пошук по всіх документах" onClick={() => setOpen(true)}>
        <Icon name="search" size={18} />
        <kbd>Ctrl K</kbd>
      </button>
      {open && <Palette user={user} onClose={() => setOpen(false)} />}
    </>
  );
}

function Marked({ text, q }: { text: string; q: string }) {
  const at = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + q.length)}</mark>
      {text.slice(at + q.length)}
    </>
  );
}

function Palette({ user, onClose }: { user: User; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [docs, setDocs] = useState<{ q: string; rows: Doc[] } | null>(null);
  const [people, setPeople] = useState<PersonPick[]>([]);
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [failed, setFailed] = useState("");
  const [at, setAt] = useState(0);
  const navigate = useNavigate();
  const show = useShowDoc();
  const newest = useNewest();
  const box = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const text = q.trim();
  const leads = user.role !== "user";

  useEffect(() => {
    // whose list one may open: «Реєстр» of one person is for those who lead people
    if (leads) api.people().then(setPeople, () => undefined);
    if (user.role !== "admin") api.cases().then(setCases, () => undefined);
  }, [leads, user.role]);
  useEffect(() => {
    // «state» puts the urgent first, then those without a виконавець, overdue, on review
    const ask = () =>
      void newest(
        api.documents(text ? { q: text, sort: "state" } : { kind: "incoming", tab: "open", sort: "state" }, 0, text ? WAITING : 20),
        (found) => {
          setDocs({ q: text, rows: found.rows });
          setAt(0);
          setFailed("");
        },
        setFailed,
      );
    const timer = window.setTimeout(ask, text ? 150 : 0);
    return () => window.clearTimeout(timer);
  }, [text, newest]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    input.current?.focus();
    return () => {
      if (document.activeElement === document.body) before?.focus({ preventScroll: true });
    };
  }, []);

  const close = (then: () => void) => () => {
    onClose();
    then();
  };
  const his = (d: Doc) => (user.role === "user" ? d.state === "work" : d.urgent || d.state !== "work" || lateDoc(d));
  const has = (s: string) => text !== "" && s.toLowerCase().includes(text.toLowerCase());
  const items: Found[] = [
    ...(docs?.rows ?? []).filter((d) => docs?.q || his(d)).slice(0, WAITING).map((d) => ({
      key: `d${d.id}`,
      group: docs?.q ? "Документи" : "Чекає на вас",
      text: `${docNo(d.number)} ${d.summary || "Зміст ще не вписано"}`,
      side: d.urgent && d.state !== "closed" ? <span className="late-text">Терміново</span> : <State d={d} />,
      go: close(() => show(d.id)),
    })),
    ...people.filter((p) => p.role !== "superchief" && has(p.name)).slice(0, 4).map((p) => ({ key: `p${p.id}`, group: "Люди", text: p.name, side: `${p.load} в роботі`, go: close(() => navigate(`/reiestr?who=${p.id}`)) })),
    ...cases.filter((c) => has(`${c.number} ${c.title}`)).slice(0, 4).map((c) => ({ key: `c${c.id}`, group: "Справи", text: `${c.number} ${c.title}`, side: c.responsible.name, go: close(() => navigate(`/spravy?case=${c.id}`)) })),
  ];
  const on = Math.min(at, items.length - 1);
  useLayoutEffect(() => {
    const row = box.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!row || !bar.current) return;
    bar.current.style.transform = `translateY(${row.offsetTop}px)`;
    row.scrollIntoView?.({ block: "nearest" });
  });

  return (
    <div
      className="finder"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        else if (e.key === "Tab") e.preventDefault(); // the arrows walk here; the focus stays in the box
        else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length) {
          e.preventDefault();
          setAt((on + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
        } else if (e.key === "Enter" && docs?.q === text) {
          e.preventDefault(); // else the same Enter presses the button of the window that opens
          items[on]?.go();
        }
      }}
    >
      <div className="over-bg" onClick={onClose} aria-hidden="true" />
      <div className="finder-box" role="dialog" aria-modal="true" aria-label="Пошук">
        <label className="finder-top">
          <Icon name="search" size={20} />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="№, зміст, прізвище або справа"
            aria-label="Пошук по всіх документах"
            role="combobox"
            aria-expanded="true"
            aria-controls="found"
            aria-activedescendant={items[on] && `f-${items[on].key}`}
          />
          {q && (
            <button type="button" className="x" aria-label="Очистити пошук" onClick={() => (setQ(""), input.current?.focus())}>
              <Icon name="x" size={14} />
            </button>
          )}
        </label>
        <div className="finder-list" id="found" role="listbox" aria-label="Знайдене" ref={box}>
          {items.length > 0 && <div className="finder-bar" ref={bar} aria-hidden="true" />}
          {items.map((f, i) => (
            <div key={f.key} role="presentation">
              {f.group !== items[i - 1]?.group && <h3>{f.group}</h3>}
              <button type="button" tabIndex={-1} role="option" id={`f-${f.key}`} aria-selected={i === on} onClick={f.go} onMouseMove={() => i !== on && setAt(i)}>
                <span>
                  <Marked text={f.text} q={docs?.q ?? ""} />
                </span>
                <span className="muted">{f.side}</span>
              </button>
            </div>
          ))}
          {failed ? <p className="problem">{failed}</p> : docs && !items.length && <p className="muted">{docs.q ? `За «${docs.q}» нічого немає` : "Зараз на вас нічого не чекає"}</p>}
        </div>
      </div>
    </div>
  );
}
