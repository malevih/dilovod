/* «Довідка» (1.4): the instruction for people (/dovidka) and for the admin (/dovidka/admin).
   The text lives in help/content.tsx; «Завантажити PDF» is the browser's print → «Save as PDF». */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ADMIN, PEOPLE, type HelpSection } from "../help/content";

export default function HelpPage({ part, admin }: { part: "people" | "admin"; admin: boolean }) {
  const sections: HelpSection[] = part === "admin" ? ADMIN : PEOPLE;
  const title = part === "admin" ? "Довідка для адміністратора" : "Довідка";

  useEffect(() => {
    document.title = `${title} — Діловод`;
  }, [title]);

  // «На цій сторінці» marks the section being read, like GitHub and Stripe docs: the last one
  // whose heading has passed the top of the screen; at the very bottom, the last section
  const [current, setCurrent] = useState(sections[0]?.id ?? "");
  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
        let found = sections[0]?.id ?? "";
        for (const s of sections) {
          const el = document.getElementById(s.id);
          if (el && el.getBoundingClientRect().top <= 120) found = s.id;
        }
        setCurrent(atBottom ? (sections[sections.length - 1]?.id ?? found) : found);
      });
    };
    update();
    document.addEventListener("scroll", update, true); // the page or its main column scrolls
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [sections]);

  return (
    <>
      <header className="topbar">
        <div style={{ flex: "1 1 400px" }}>
          {part === "admin" && (
            <nav aria-label="Навігація" className="no-print" style={{ fontSize: "var(--fs-s)", color: "var(--ink-2)" }}>
              <Link to="/dovidka" style={{ textDecoration: "none" }}>Довідка</Link> / Для адміністратора
            </nav>
          )}
          <h1 id="page-title" tabIndex={-1}>{title}</h1>
        </div>
        <button type="button" className="btn2 no-print" onClick={() => window.print()} title="Відкриється друк: виберіть «Зберегти як PDF»">
          Завантажити PDF
        </button>
      </header>
      <div className="content">
        {/* the text takes the grey area (~80%), «На цій сторінці» a narrow column that stays (11.11) */}
        <div className="help help-page">
          <article className="help-text">
            {sections.map((s) => (
              <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`}>
                <h2 id={`${s.id}-h`}>
                  {s.title}
                  {s.tag && <span className="tag">{s.tag}</span>}
                </h2>
                {s.body}
              </section>
            ))}
          </article>
          <nav className="toc" aria-label="На цій сторінці">
            <div className="toc-label">На цій сторінці</div>
            <ul>
              {sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} aria-current={current === s.id ? "location" : undefined}>
                    {s.title}
                  </a>
                </li>
              ))}
            </ul>
            {part === "people" && admin && (
              <Link className="toc-more no-print" to="/dovidka/admin">
                Довідка для адміністратора
              </Link>
            )}
          </nav>
        </div>
      </div>
    </>
  );
}
