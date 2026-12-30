/* A page of the work part: the title and the tools in one line, the rest of the window below it. */
import { useEffect, type ReactNode } from "react";

export function Page({ title, name = title, note, tools, beside, children }: { title: ReactNode; name?: ReactNode; note?: string; tools?: ReactNode; /** right after the title */ beside?: ReactNode; children: ReactNode }) {
  const tab = typeof name === "string" ? name : "";
  useEffect(() => {
    if (tab) document.title = `${tab} — Діловод`;
  }, [tab]);
  return (
    <div className="workpage">
      <header className="work-head">
        <h1 id="page-title" tabIndex={-1}>
          {title}
        </h1>
        {note && <span className="muted">{note}</span>}
        {beside}
        <span className="spacer" />
        {tools}
      </header>
      {children}
    </div>
  );
}
