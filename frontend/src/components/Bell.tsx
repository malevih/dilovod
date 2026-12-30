/* The bell (docs/contracts/redesign.md, rules 14–16): a line stays until it is clicked. */
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, type BellLine } from "../api";
import { docNo, message, when } from "../lib";
import { useFresh } from "./hooks";
import { useUndo } from "./Undo";
import { Icon } from "./ui";

const POLL_MS = 5 * 60_000; // «Строк завтра» comes with the day, not with an event

export function Bell() {
  const [bell, setBell] = useState<{ unread: number; lines: BellLine[] }>({ unread: 0, lines: [] });
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { say } = useUndo();
  const load = () => api.notifications().then(setBell, () => undefined); // quiet: the page itself says when there is no connection
  useFresh(load);
  useEffect(() => {
    const timer = window.setInterval(load, POLL_MS);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const read = (line?: BellLine) => {
    api.readNotification(line?.id).then(load, (e) => say(message(e)));
    if (!line) return;
    setOpen(false);
    navigate(`/reiestr?doc=${line.document_id}`);
  };
  return (
    <div className="bell" ref={wrap}>
      <button type="button" className="bell-button" aria-expanded={open} aria-label={`Сповіщення, непрочитаних ${bell.unread}`} onClick={() => setOpen(!open)}>
        <Icon name="bell" size={20} width={1.8} />
        {bell.unread > 0 && <b className="num">{bell.unread > 99 ? "99+" : bell.unread}</b>}
      </button>
      {open && (
        <section className="bell-list" role="dialog" aria-label="Сповіщення">
          <header>
            <h2>Сповіщення</h2>
            {bell.unread > 0 && (
              <button type="button" className="btn2 quiet" onClick={() => read()}>
                Прочитати всі
              </button>
            )}
          </header>
          <ul>
            {bell.lines.map((l) => (
              <li key={l.id}>
                <button type="button" className={l.read ? undefined : "new"} onClick={() => read(l)}>
                  <i aria-hidden="true" />
                  <span>
                    <b>{l.title}</b>
                    <span className="muted">
                      {docNo(l.number)}
                      {l.summary && `, ${l.summary}`}
                    </span>
                  </span>
                  <time dateTime={l.at}>{when(l.at)}</time>
                </button>
              </li>
            ))}
          </ul>
          {!bell.lines.length && <p className="muted">Поки нічого нового.</p>}
        </section>
      )}
    </div>
  );
}
