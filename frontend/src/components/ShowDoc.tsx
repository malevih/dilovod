/* A document over any page (live.md, rule 5): from the bell and from the search one does not leave
   the page one is on. */
import { createContext, useCallback, useContext, useRef, type ReactNode } from "react";
import { api, type User } from "../api";
import { DocCard } from "./DocCard";
import { docChanged, useCard } from "./doc";
import { useNewest, useOffice } from "./hooks";
import { Over } from "./Over";
import { useUndo } from "./Undo";

const ShowDoc = createContext<(id: number) => void>(() => undefined);
export const useShowDoc = () => useContext(ShowDoc);

export function ShowDocProvider({ user, children }: { user: User; children: ReactNode }) {
  const card = useCard();
  const { say } = useUndo();
  const newest = useNewest();
  const open = useRef(card.open);
  open.current = card.open;
  const show = useCallback(
    (id: number) =>
      void newest(
        api.document(id),
        (d) => void open.current(d),
        () => say("Цього документа вже немає або ви його не бачите."),
      ),
    [newest, say],
  );
  return (
    <ShowDoc.Provider value={show}>
      {children}
      {card.doc && <Shown user={user} card={card} doc={card.doc} />}
    </ShowDoc.Provider>
  );
}

function Shown({ user, card, doc }: { user: User; card: ReturnType<typeof useCard>; doc: NonNullable<ReturnType<typeof useCard>["doc"]> }) {
  const { people, items } = useOffice();
  return (
    <Over label="Документ" onClose={card.close}>
      <DocCard
        doc={doc}
        user={user}
        people={people}
        items={items}
        onClose={card.close}
        onDirty={card.setDirty}
        onChanged={(d) => {
          card.settle(d);
          docChanged(doc.id, d);
        }}
      />
    </Over>
  );
}
