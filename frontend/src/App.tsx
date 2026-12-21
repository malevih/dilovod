/* The app shell: login gate, the side menu, routes to every page, live updates. */
import { useEffect, useRef, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { api, type User } from "./api";
import { Icon, Loading } from "./components/ui";
import { AppFooter } from "./components/Version";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { LiveProvider } from "./components/LiveProvider";
import { useAttention } from "./menuNumbers";
import { ProposalDialog } from "./components/ProposalDialog";
import { ProfileDialog } from "./components/UserDialogs";
import { Toast } from "./components/ui";
import AuditPage from "./pages/AuditPage";
import DictionariesPage from "./pages/DictionariesPage";
import ErrorsPage from "./pages/ErrorsPage";
import HomePage from "./pages/HomePage";
import MockupPage from "./pages/MockupPage";
import HelpPage from "./pages/HelpPage";
import LoginPage from "./pages/LoginPage";
import ProposalsPage from "./pages/ProposalsPage";
import SessionsPage from "./pages/SessionsPage";
import UsersPage from "./pages/UsersPage";

const RETURN_TO = "dilovod.return-to";

export default function App() {
  // undefined: still asking the server; null: not logged in
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [expired, setExpired] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    api.me().then(setUser, () => setUser(null));
    const onExpired = () => setExpired(true);
    window.addEventListener("dilovod:session-expired", onExpired);
    return () => window.removeEventListener("dilovod:session-expired", onExpired);
  }, []);

  if (user === undefined) return <Loading />;

  if (user === null) {
    return (
      <LoginPage
        onLogin={(u) => {
          setUser(u);
          // after «Сеанс завершено» back to that page; otherwise stay on the address typed
          let back: string | null = null;
          try {
            back = sessionStorage.getItem(RETURN_TO);
            sessionStorage.removeItem(RETURN_TO);
          } catch {
            // private mode: nothing remembered
          }
          if (back) navigate(back, { replace: true });
        }}
      />
    );
  }

  const loginAgain = () => {
    try {
      sessionStorage.setItem(RETURN_TO, location.pathname + location.search);
    } catch {
      // nothing to remember
    }
    setExpired(false);
    setUser(null);
  };

  return (
    <LiveProvider>
    <div className="shell">
      <Sidebar
        user={user}
        onProfile={() => api.me().then(setUser, () => undefined)}
        onLogout={async () => {
          await api.logout().catch(() => undefined);
          navigate("/", { replace: true }); // the next sign-in starts on the home page, not on the last page
          setUser(null);
        }}
      />
      <main className="main" id="main">
        <FocusOnRoute />
        <ErrorBoundary resetKey={location.pathname}>
        <Routes>
          <Route path="/" element={<HomePage user={user} />} />
          <Route path="/maket" element={<MockupPage />} />
          <Route path="/seansy" element={<SessionsPage me={user} />} />
          {/* 1.7.0: «Адміністрування» — the admin's pages as tabs; the old addresses lead there */}
          <Route path="/admin" element={<Navigate to="/admin/korystuvachi" replace />} />
          <Route path="/admin/korystuvachi" element={user.role === "admin" ? <UsersPage me={user} /> : <Navigate to="/" replace />} />
          <Route path="/admin/dovidnyky" element={user.role === "admin" ? <DictionariesPage /> : <Navigate to="/" replace />} />
          <Route path="/admin/audit" element={user.role === "admin" ? <AuditPage /> : <Navigate to="/" replace />} />
          <Route path="/admin/pomylky" element={user.role === "admin" ? <ErrorsPage /> : <Navigate to="/" replace />} />
          <Route path="/admin/propozytsii" element={user.role === "admin" ? <ProposalsPage /> : <Navigate to="/" replace />} />
          <Route path="/audit" element={<Navigate to="/admin/audit" replace />} />
          <Route path="/korystuvachi" element={<Navigate to="/admin/korystuvachi" replace />} />
          <Route path="/pomylky" element={<Navigate to="/admin/pomylky" replace />} />
          <Route path="/dovidka" element={<HelpPage part="people" admin={user.role === "admin"} />} />
          <Route path="/dovidka/admin" element={user.role === "admin" ? <HelpPage part="admin" admin /> : <Navigate to="/dovidka" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </ErrorBoundary>
        <AppFooter />
      </main>
      {expired && <SessionExpired onLogin={loginAgain} />}
    </div>
    </LiveProvider>
  );
}

function Badge({ n, label, tone = "red" }: { n: number; label: string; tone?: "red" | "grey" | "blue" }) {
  if (!n) return null;
  const style =
    tone === "grey"
      ? { color: "var(--navy-ink)", background: "var(--navy-4)" }
      : { color: "#fff", background: tone === "blue" ? "var(--blue)" : "var(--err-fill)" };
  return (
    <>
      <span className="count" aria-label={`${label}: ${n}`} style={{ marginLeft: "auto", ...style }}>
        {n}
      </span>
      <span className="dot" aria-hidden="true" />
    </>
  );
}

const SIDE_KEY = "dilovod.side";

/** Folded to icons or not: remembered in this browser, Ctrl+B like in an editor. */
function useFolded(): [boolean, () => void] {
  const [folded, setFolded] = useState(() => {
    try {
      return localStorage.getItem(SIDE_KEY) === "mini";
    } catch {
      return false;
    }
  });
  const toggle = () =>
    setFolded((f) => {
      try {
        localStorage.setItem(SIDE_KEY, f ? "full" : "mini");
      } catch {
        // private mode: just not remembered
      }
      return !f;
    });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return [folded, toggle];
}

function Sidebar({ user, onLogout, onProfile }: { user: User; onLogout: () => void; onProfile: () => void }) {
  const attention = useAttention(user.role === "admin");
  const { pathname } = useLocation();
  const [proposing, setProposing] = useState(false);
  const [sent, setSent] = useState(false);
  const [profile, setProfile] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [folded, toggle] = useFolded();
  const label = folded ? "Показати меню" : "Сховати меню";
  return (
    <aside className={folded ? "side mini" : "side"}>
      <div className="side-head">
        <NavLink to="/" className="brand" aria-label="dilovod, головна">
          <span className="brand-mark">
            <Icon name="check" size={18} width={2.2} />
          </span>
          <span>
            <b>dilovod</b>
            <small>облік документів</small>
          </span>
        </NavLink>
        <button type="button" className="side-toggle" onClick={toggle} aria-label={label} aria-expanded={!folded} title={`${label} (Ctrl+B)`}>
          <Icon name="panel" />
        </button>
      </div>
      <nav className="nav" aria-label="Розділи">
        <NavLink to="/" end title="Головна">
          <Icon name="overview" />
          <span className="lbl">Головна</span>
        </NavLink>
        {user.role === "admin" && (
          <NavLink to="/admin" title="Адміністрування" className={({ isActive }) => (isActive || pathname.startsWith("/admin/") ? "active" : "")}>
            <Icon name="shield" />
            <span className="lbl">Адміністрування</span>
            <Badge n={attention.failed_logins + attention.errors} label="невдалі входи й нові помилки" />
          </NavLink>
        )}
        <NavLink to="/maket" title="Документи (макет)">
          <Icon name="list" />
          <span className="lbl">Документи (макет)</span>
        </NavLink>
        <button type="button" className="navbtn" title="Пропозиції" onClick={() => setProposing(true)}>
          <Icon name="bulb" />
          <span className="lbl">Пропозиції</span>
        </button>
        {/* in the list, not pinned to the bottom (11.11, Дмитрий) */}
        <NavLink to="/dovidka" title="Довідка">
          <Icon name="help" />
          <span className="lbl">Довідка</span>
        </NavLink>
      </nav>
      <div className="me">
        <span className="avatar" aria-hidden="true" title={folded ? user.name : undefined}>
          {user.name.slice(0, 1)}
        </span>
        <span>
          {/* 1.8: the name opens «Мій профіль» */}
          <button type="button" className="me-name" title="Мій профіль" onClick={() => setProfile(true)}>
            {user.name}
          </button>
          {/* «Мої сеанси» moved into «Мій профіль» (1.8.1) */}
          <small>{user.role_label}</small>
        </span>
        <button onClick={onLogout}>Вийти</button>
      </div>
      {folded && (
        <button type="button" className="side-toggle" style={{ alignSelf: "center" }} onClick={onLogout} aria-label="Вийти" title="Вийти">
          <Icon name="logout" />
        </button>
      )}
      {proposing && (
        <ProposalDialog
          onClose={() => setProposing(false)}
          onSent={() => {
            setProposing(false);
            setSent(true);
          }}
        />
      )}
      {sent && <Toast text="Пропозицію надіслано" onDone={() => setSent(false)} />}
      {profile && (
        <ProfileDialog
          me={user}
          onClose={() => setProfile(false)}
          onDone={(text) => {
            setProfile(false);
            setSaved(text);
            onProfile();
          }}
        />
      )}
      {saved && <Toast text={saved} onDone={() => setSaved(null)} />}
    </aside>
  );
}

/** After a page change the screen reader starts at the new page's title. */
function FocusOnRoute() {
  const { pathname } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // a quick click on «На цій сторінці» (a #anchor) within these 50 ms must not be undone by
    // focusing the title at the top (1.6.0: the help e2e test caught it now and then)
    const timer = window.setTimeout(() => {
      if (!window.location.hash) document.querySelector<HTMLElement>("#page-title")?.focus();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [pathname]);
  return null;
}

function SessionExpired({ onLogin }: { onLogin: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => button.current?.focus(), []);
  return (
    <div className="overlay" style={{ backdropFilter: "blur(3px)" }}>
      <div className="overlay-bg" aria-hidden="true" />
      <div
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="se-title"
        aria-describedby="se-text"
        style={{ maxWidth: 420, marginTop: 150, padding: 32, display: "flex", flexDirection: "column", alignItems: "center", gap: 14, textAlign: "center" }}
      >
        <span className="empty-icon" style={{ width: 56, height: 56, background: "var(--blue-bg)", color: "var(--blue)" }}>
          <Icon name="lock" size={28} />
        </span>
        <h2 id="se-title" style={{ fontSize: 20 }}>
          Сеанс завершено
        </h2>
        <p id="se-text" style={{ margin: 0, color: "var(--muted)" }}>
          Довго не було дій, скінчився час сеансу або його завершили з іншого місця. Увійдіть знову, і dilovod поверне вас на цю саму сторінку.
        </p>
        <button ref={button} className="btn1" style={{ alignSelf: "stretch", height: 48 }} onClick={onLogin}>
          Увійти знову
        </button>
      </div>
    </div>
  );
}
