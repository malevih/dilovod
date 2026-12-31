/* «Мої сеанси» (1.6.2): every browser where I am signed in; end the ones I forgot. */
import { useEffect } from "react";
import type { User } from "../api";
import { SessionList } from "../components/Sessions";
import { limitsText } from "../lib";

export default function SessionsPage({ me }: { me: User }) {
  useEffect(() => {
    document.title = "Мої сеанси — Діловод";
  }, []);
  return (
    <>
      <header className="topbar">
        <div>
          <h1 id="page-title" tabIndex={-1}>Мої сеанси</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>Де ви зараз у системі. Забули вийти на іншому ПК — завершіть той сеанс тут.</p>
        </div>
      </header>
      <div className="content">
        <SessionList />
        <p className="muted" style={{ margin: 0, fontSize: "var(--fs-s)" }}>{limitsText(me.role)}</p>
      </div>
    </>
  );
}
