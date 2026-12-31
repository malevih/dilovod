/* How a document looks in any list: its №, зміст, deadline, стан (redesign.md, rules 5–10). */
import { useEffect, useState } from "react";
import { useBlocker } from "react-router-dom";
import { api, type Doc } from "../api";
import { docNo, dueOf, lateDoc, look, lookOrder, nearDay } from "../lib";
import type { Column } from "./DataTable";
import { useConfirm } from "./Confirm";
import { DOC_CHANGED } from "./hooks";
import { Urgent } from "./ui";

/** «ред. Прізвище»: the зміст was changed by somebody who is not its author. */
export const Edited = ({ d }: { d: Doc }) => (d.summary_editor ? <small className="red-by"> ред. {d.summary_editor.name}</small> : null);
export const State = ({ d }: { d: Doc }) => {
  const { kind, label } = look(d);
  return (
    <span className={`state ${kind}`}>
      <i aria-hidden="true" />
      {label}
    </span>
  );
};
export const Due = ({ d }: { d: Doc }) =>
  d.kind === "prepared" ? <span className="muted">—</span> : <span className={d.state !== "closed" && lateDoc(d) ? "num late-text" : "num"}>{nearDay(dueOf(d))}</span>;
/** The columns every list of documents has; a page takes those it needs. The keys are the server's
 *  sort keys, the functions sort where all the rows are here. */
export const docColumns = {
  number: {
    key: "number",
    label: "№",
    width: 212, // «№ 1026» and «Терміново» beside it
    render: (d) => (
      <span className="docno">
        {docNo(d.number)}
        {d.urgent && <Urgent />}
      </span>
    ),
    sort: (d) => d.number,
  },
  summary: {
    key: "summary",
    label: "Стислий зміст",
    render: (d) =>
      d.summary ? (
        <span title={d.summary}>
          <b className="what">{d.summary}</b>
          <Edited d={d} />
        </span>
      ) : (
        <span className="muted">зміст ще не вписано</span>
      ),
    sort: (d) => d.summary,
  },
  who: { key: "who", label: "Виконавець", width: 190, render: (d) => d.executor?.name ?? "—", sort: (d) => d.executor?.name ?? "" },
  // an urgent one is first by the deadline too (stages4-7.md, rule 2)
  due: { key: "due", label: "Строк", width: 136, render: (d) => <Due d={d} />, sort: (d) => `${d.urgent && d.state !== "closed" ? 0 : 1}${dueOf(d)}` },
  state: { key: "state", label: "Стан", width: 170, render: (d) => <State d={d} />, sort: (d) => `${lookOrder(d)}${dueOf(d)}` },
} satisfies Record<string, Column<Doc>>;

export const docText = (d: Doc) => [d.number, d.summary, d.executor?.name, ...d.addressees.map((p) => p.name)].join(" ");
export const rowClass = (open: number | null) => (d: Doc) => (d.id === open ? "picked" : d.state === "closed" ? "done" : undefined);

type Changed = { id: number; doc: Doc | null };
/** Told by the window over the page (ShowDoc) to the page under it. */
export const docChanged = (id: number, doc: Doc | null) => window.dispatchEvent(new CustomEvent<Changed>(DOC_CHANGED, { detail: { id, doc } }));

/** The open document. Leaving a card with something typed and not sent (a remark, a reason) asks
 *  first. open() and close() say whether it was left. */
export function useCard() {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [dirty, setDirty] = useState(false);
  const confirm = useConfirm();
  const mayLeave = () => confirm({ title: "Закрити без збереження?", text: "Введене в картці не збережеться.", action: "Закрити" });
  const go = async (next: Doc | null) => {
    if (next?.id !== doc?.id) {
      if (dirty && !(await mayLeave())) return false;
      setDirty(false);
    }
    setDoc(next);
    return true;
  };
  useEffect(() => {
    const changed = (e: Event) => {
      const { id, doc: now } = (e as CustomEvent<Changed>).detail;
      setDoc((shown) => (shown?.id === id ? now : shown));
    };
    window.addEventListener(DOC_CHANGED, changed);
    return () => window.removeEventListener(DOC_CHANGED, changed);
  }, []);
  /** The same document as it is now (null: it is gone). A save that comes back after the card was
   *  closed or another one opened does not bring the old one back. */
  const refresh = (now: Doc | null) => setDoc((shown) => (now && shown?.id !== now.id ? shown : now));
  /** In a window over the page: once the document went on to its next стан, the window has done its
   *  work and closes. */
  const settle = (now: Doc | null) => refresh(now && now.id === doc?.id && now.state !== doc.state ? null : now);
  /** Opened by the person: he has seen what the bell says about it (live.md, rule 2). */
  const open = async (next: Doc) => {
    const opened = await go(next);
    if (opened) api.readNotification({ document_id: next.id }).catch(() => undefined); // the bell keeps the line then
    return opened;
  };
  /** Put on the table by the page itself: nothing is read. */
  const lay = (first: Doc) => setDoc(first);
  return { doc, open, lay, close: () => go(null), refresh, settle, setDirty, dirty, mayLeave };
}

/** The page's own card: it also asks when one leaves the page. */
export function useOpenDoc() {
  const card = useCard();
  const { dirty, mayLeave } = card;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state === "blocked") void mayLeave().then((yes) => (yes ? blocker.proceed() : blocker.reset()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocker.state]);
  return card;
}
