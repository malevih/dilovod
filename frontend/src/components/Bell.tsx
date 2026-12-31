/* The bell (docs/contracts/live.md, rules 1–4). What is read is kept on the server: all screens of
   the person show the same. */
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { api, type BellLine } from "../api";
import { docNo, message, when } from "../lib";
import { useFresh } from "./hooks";
import { useShowDoc } from "./ShowDoc";
import { useUndo } from "./Undo";
import { Icon } from "./ui";

const POLL_MS = 5 * 60_000; // «Строк завтра» comes with the day, not with an event
const HOLD_MS = 1200; // as long as the ring round ✓ takes to close (index.css, bell-hold)
const POP_MS = 6000;

/** Where the mouse itself is: a row that comes under a still cursor is not «навели». */
const mouse = { x: 0, y: 0 };
document.addEventListener("pointermove", (e) => Object.assign(mouse, { x: e.clientX, y: e.clientY }), true);

export function Bell() {
  const [bell, setBell] = useState<{ unread: number; lines: BellLine[] }>({ unread: 0, lines: [] });
  const [open, setOpen] = useState(false);
  const [rung, setRung] = useState(0);
  const [news, setNews] = useState<{ id: number; more: number } | null>(null);
  const known = useRef<Set<number> | null>(null);
  const order = useRef<number[]>([]); // while the list is open a line does not jump away once it is read
  const wrap = useRef<HTMLDivElement>(null);
  const show = useShowDoc();
  const { say } = useUndo();
  const isOpen = useRef(open);
  isOpen.current = open;

  const load = () =>
    api.notifications().then(
      (now) => {
        const fresh = known.current ? now.lines.filter((l) => !l.read && !known.current?.has(l.id)) : [];
        known.current = new Set([...(known.current ?? []), ...now.lines.map((l) => l.id)]);
        setBell(now);
        if (!fresh.length) return;
        setRung((n) => n + 1);
        const first = fresh.find((l) => l.level === "urgent") ?? fresh[0];
        if (!isOpen.current)
          setNews((shown) => {
            // an urgent one gives way only to another urgent one
            const stays = now.lines.some((l) => l.id === shown?.id && !l.read && l.level === "urgent");
            return stays && first.level !== "urgent" ? shown : { id: first.id, more: fresh.length };
          });
      },
      () => undefined, // quiet: the page itself says when there is no connection
    );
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

  if (open) order.current = [...bell.lines.map((l) => l.id).filter((id) => !order.current.includes(id)), ...order.current];
  else order.current = [];
  const lines = [...bell.lines].sort((a, b) => order.current.indexOf(a.id) - order.current.indexOf(b.id));
  const mark = (what: Parameters<typeof api.readNotification>[0]) => void api.readNotification(what).then(load, (e) => say(message(e)));
  const list = () => {
    setNews(null);
    setOpen(true);
  };
  const go = (l: BellLine) => {
    setNews(null);
    setOpen(false);
    show(l.document_id); // and it is read: opening a document reads everything about it
  };
  const alarm = bell.lines.some((l) => !l.read && l.level);
  const pop = bell.lines.find((l) => l.id === news?.id && !l.read); // read on another screen: it goes here too
  return (
    <div className="bell" ref={wrap}>
      <button
        type="button"
        className={alarm ? "bell-button alarm" : "bell-button"}
        aria-expanded={open}
        aria-label={`Сповіщення, непрочитаних ${bell.unread}${alarm ? ", є термінові або прострочені" : ""}`}
        onClick={() => (open ? setOpen(false) : list())}
      >
        <span key={`ring${rung}`} className={rung ? "ringing" : undefined}>
          <Icon name="bell" size={20} width={1.8} />
        </span>
        {bell.unread > 0 && (
          <b className="num" key={`n${bell.unread}`}>
            {bell.unread > 99 ? "99+" : bell.unread}
          </b>
        )}
      </button>
      {open && (
        <section className="bell-list" role="dialog" aria-label="Сповіщення">
          <header>
            <h2>Сповіщення</h2>
            {bell.unread > 0 && (
              <button type="button" className="btn2 quiet" onClick={() => mark({})}>
                Прочитати всі
              </button>
            )}
          </header>
          <ul>
            {lines.map((l) => (
              <Row key={l.id} line={l} onOpen={() => go(l)} onMark={(read) => mark({ id: l.id, read })} />
            ))}
          </ul>
          {!bell.lines.length && <p className="muted">Поки нічого нового.</p>}
        </section>
      )}
      {pop && !open && <News key={pop.id} line={pop} more={news?.more ?? 1} onOpen={() => go(pop)} onList={list} onHide={() => setNews(null)} />}
    </div>
  );
}

const Title = ({ line: l }: { line: BellLine }) => (
  <b className={l.level === "late" && !l.read ? "late-text" : undefined}>
    {l.level === "urgent" && <em className={l.read ? undefined : "late-text"}>Терміново. </em>}
    {l.title}
  </b>
);
const About = ({ line: l }: { line: BellLine }) => (
  <span className="muted">
    {docNo(l.number)}
    {l.summary && `, ${l.summary}`}
  </span>
);

/** Read when the cursor is held on it. The count starts only when the mouse itself comes to the
 *  line: a list that opened, scrolled or changed under a still cursor reads nothing. */
function Row({ line: l, onOpen, onMark }: { line: BellLine; onOpen: () => void; onMark: (read: boolean) => void }) {
  const [holding, setHolding] = useState(false);
  const markIt = useRef(onMark);
  markIt.current = onMark;
  useEffect(() => {
    if (!holding) return;
    const timer = window.setTimeout(() => {
      setHolding(false);
      markIt.current(true);
    }, HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [holding]);
  const urgent = l.level === "urgent" && !l.read; // only opening the document reads it
  const enter = (e: PointerEvent) => {
    const still = Math.abs(e.clientX - mouse.x) < 1 && Math.abs(e.clientY - mouse.y) < 1;
    if (e.pointerType === "mouse" && !still && !l.read && !urgent) setHolding(true);
  };
  return (
    <li className={`${l.read ? "" : "new"} ${l.level && !l.read ? "alarm" : ""}`} onPointerEnter={enter} onPointerLeave={() => setHolding(false)}>
      <button type="button" className="bell-open" onClick={onOpen}>
        <i aria-hidden="true" />
        <span>
          <Title line={l} />
          <About line={l} />
        </span>
        <time dateTime={l.at}>{when(l.at)}</time>
      </button>
      {!urgent && (
        <button
          type="button"
          className={holding ? "bell-mark holding" : "bell-mark"}
          title={l.read ? "Зробити непрочитаним" : "Прочитано"}
          aria-label={l.read ? "Зробити непрочитаним" : "Позначити прочитаним"}
          onClick={() => {
            setHolding(false);
            onMark(!l.read);
          }}
        >
          <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
            <circle cx="16" cy="16" r="14" />
            <path d={l.read ? "M11 18v-4a5 5 0 0 1 10 0v4l1.500 2h-13zM15 23h2" : "m11 16.500 3.500 3.500 7-8"} />
          </svg>
        </button>
      )}
    </li>
  );
}

/** What has just come. An ordinary one goes by itself (the number stays), an urgent one waits. */
function News({ line: l, more, onOpen, onList, onHide }: { line: BellLine; more: number; onOpen: () => void; onList: () => void; onHide: () => void }) {
  const [hover, setHover] = useState(false);
  const hide = useRef(onHide);
  hide.current = onHide;
  const urgent = l.level === "urgent";
  useEffect(() => {
    if (urgent || hover) return;
    const timer = window.setTimeout(() => hide.current(), POP_MS);
    return () => window.clearTimeout(timer);
  }, [urgent, hover]);
  return (
    <section className="bell-news" role={urgent ? "alert" : "status"} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <Title line={l} />
      <button type="button" className="x" onClick={onHide} aria-label="Сховати">
        <Icon name="x" size={14} />
      </button>
      <About line={l} />
      <div>
        <button type="button" className="btn1" onClick={onOpen}>
          Відкрити
        </button>
        {more > 1 && (
          <button type="button" className="btn2" onClick={onList}>
            Усі нові: {more}
          </button>
        )}
      </div>
    </section>
  );
}
