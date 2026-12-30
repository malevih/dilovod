/* «Скасувати» after an action (stage2-roles.md, rules 9–13): one toast for the whole app; the
   newest action replaces the older offer. The server decides whether it may still be undone. */
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { api, type Doc, type UndoAction } from "../api";
import { message } from "../lib";
import { Toast } from "./ui";

type Offer = { text: string; doc: number; action: UndoAction; after: (doc: Doc | null) => void };
type Say = (text: string) => void;
const UndoContext = createContext<{ offer: (o: Offer) => void; say: Say }>({ offer: () => undefined, say: () => undefined });

/** offer(): after an action — the toast with «Скасувати»; say(): a plain message. */
export const useUndo = () => useContext(UndoContext);

export function UndoProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<{ key: number; text: string; offer?: Offer } | null>(null);
  const offer = useCallback((o: Offer) => setShown({ key: Date.now(), text: o.text, offer: o }), []);
  const say = useCallback<Say>((text) => setShown({ key: Date.now(), text }), []);
  const done = useCallback(() => setShown(null), []);
  const undo = async () => {
    const o = shown?.offer;
    setShown(null);
    if (!o) return;
    try {
      o.after(await api.undo(o.doc, o.action));
      say("Скасовано");
    } catch (e) {
      say(message(e));
    }
  };
  return (
    <UndoContext.Provider value={{ offer, say }}>
      {children}
      {shown && <Toast key={shown.key} text={shown.text} action={shown.offer ? "Скасувати" : undefined} onAction={undo} onDone={done} />}
    </UndoContext.Provider>
  );
}
