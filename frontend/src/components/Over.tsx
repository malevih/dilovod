/* A window over the page (live.md, rule 5): grows out of the row that opened it and goes back into it. */
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { grow, lastPressed, shrink } from "./motion";

export function Over({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const el = box.current!;
    const from = lastPressed();
    const focused = document.activeElement as HTMLElement | null;
    const opened = performance.now();
    grow(el, from?.rect);
    el.focus({ preventScroll: true });
    return () => {
      if (performance.now() - opened > 50) shrink(el, from?.el.isConnected ? from.el.getBoundingClientRect() : undefined); // not at once: React mounts twice in development
      if (focused?.isConnected) focused.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    // the question «Закрити без збереження?» in front takes its own Esc
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector('[role="alertdialog"], .finder') && close.current();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, []);
  return (
    <div className="over">
      <div className="over-bg" onClick={onClose} aria-hidden="true" />
      <div className="over-box" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ref={box}>
        {children}
      </div>
    </div>
  );
}
