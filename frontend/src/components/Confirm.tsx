/* One confirmation window for the whole program (1.4.1, Дмитрий 11.11): in the middle of the
   screen, over everything, wherever the button was. Plain, like GitHub and Linear: the question
   naming the thing, one line on what happens, «Скасувати» + the action in words; no icon. Esc and a click outside cancel. For a removal the focus
   starts on «Скасувати», so a stray Enter removes nothing.

   const confirm = useConfirm();
   if (await confirm({ title: "Видалити файл?", text: "…", action: "Видалити" })) … */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

export type ConfirmOptions = {
  title: string;
  text?: ReactNode;
  action: string; // the button: «Видалити», «Закрити», «Завантажити ще раз»
  /** a removal or a loss (red, focus on «Скасувати»); false: a plain choice (blue) */
  danger?: boolean;
};

type Ask = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Ask>(() => Promise.resolve(false));

export const useConfirm = () => useContext(ConfirmContext);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [asked, setAsked] = useState<(ConfirmOptions & { answer: (yes: boolean) => void }) | null>(null);
  const ask = useCallback<Ask>(
    (options) =>
      new Promise<boolean>((resolve) => {
        setAsked({ ...options, answer: resolve });
      }),
    [],
  );
  const close = (yes: boolean) => {
    asked?.answer(yes);
    setAsked(null);
  };
  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      {asked && <ConfirmDialog {...asked} onAnswer={close} />}
    </ConfirmContext.Provider>
  );
}

function ConfirmDialog({ title, text, action, danger = true, onAnswer }: ConfirmOptions & { onAnswer: (yes: boolean) => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  const answer = useRef(onAnswer);
  answer.current = onAnswer;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    (danger ? cancel : go).current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation(); // the window under this one stays open
        answer.current(false);
      }
      if (e.key === "Tab") {
        // two buttons: Tab moves between them and never leaves the window
        e.preventDefault();
        e.stopImmediatePropagation();
        (document.activeElement === cancel.current ? go : cancel).current?.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      opener?.focus?.();
    };
  }, [danger]);

  return (
    <div className="overlay confirm-overlay">
      <div className="overlay-bg" onClick={() => onAnswer(false)} aria-hidden="true" />
      <div className="confirm-box" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby={text ? "confirm-text" : undefined}>
        <h2 id="confirm-title">{title}</h2>
        {text && <p id="confirm-text">{text}</p>}
        <div className="confirm-actions">
          <button ref={cancel} type="button" className="btn2" onClick={() => onAnswer(false)}>
            Скасувати
          </button>
          <button ref={go} type="button" className={danger ? "btn-del" : "btn1"} onClick={() => onAnswer(true)}>
            {action}
          </button>
        </div>
      </div>
    </div>
  );
}
