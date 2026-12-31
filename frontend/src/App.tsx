/* The app shell: login gate, the header, routes to every page, live updates. */
import { useCallback, useEffect, useRef, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { api, type User } from "./api";
import { Icon, Loading, Logo } from "./components/ui";
import { AppFooter } from "./components/Version";
import { ConfirmProvider } from "./components/Confirm";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { LiveProvider } from "./components/LiveProvider";
import { useAttention } from "./menuNumbers";
import { ProposalDialog } from "./components/ProposalDialog";
import { ProfileDialog } from "./components/UserDialogs";
import { Toast } from "./components/ui";
import AuditPage from "./pages/AuditPage";
import DictionariesPage from "./pages/DictionariesPage";
import ErrorsPage from "./pages/ErrorsPage";
import CalendarPage from "./pages/work/CalendarPage";
import CasesPage from "./pages/work/CasesPage";
import ChiefDesk from "./pages/work/ChiefDesk";
import Registry from "./pages/work/Registry";
import SuperDesk from "./pages/work/SuperDesk";
import WorkerDesk from "./pages/work/WorkerDesk";
import { Bell } from "./components/Bell";
import { Finder } from "./components/Finder";
import { ShowDocProvider } from "./components/ShowDoc";
import { HelpDrawer } from "./components/HelpDrawer";
import { MAIN_LABEL } from "./lib";
import StatsPage from "./pages/StatsPage";
import ReconcilePage from "./pages/ReconcilePage";
import { UndoProvider } from "./components/Undo";
import HelpPage from "./pages/HelpPage";
import LoginPage from "./pages/LoginPage";
import ProposalsPage from "./pages/ProposalsPage";
import SessionsPage from "./pages/SessionsPage";
import UsersPage from "./pages/UsersPage";

export default function App() {
  // undefined: still asking the server; null: not logged in
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const location = useLocation();

  useEffect(() => {
    api.me().then(setUser, () => setUser(null));
    const onExpired = () => setUser(null);
    window.addEventListener("dilovod:session-expired", onExpired);
    return () => window.removeEventListener("dilovod:session-expired", onExpired);
  }, []);

  if (user === undefined) return <Loading />;

  // no session: only /login, whatever the address; after the sign-in always the desk, never the
  // page one was on (first-trial.md, rule 15)
  if (user === null) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage onLogin={setUser} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <ConfirmProvider>
    <LiveProvider>
    <UndoProvider>
    <ShowDocProvider user={user}>
    <div className="shell">
      <Header
        user={user}
        onProfile={() => api.me().then(setUser, () => undefined)}
        onLogout={async () => {
          await api.logout().catch(() => undefined);
          setUser(null);
        }}
      />
      <main className="main" id="main">
        <FocusOnRoute />
        <ErrorBoundary resetKey={location.pathname}>
        <Routes>
          <Route path="/" element={<Desk user={user} />} />
          <Route path="/reiestr" element={<Registry user={user} />} />
          <Route path="/dokumenty" element={<Navigate to="/reiestr" replace />} />
          <Route path="/spravy" element={<CasesPage user={user} />} />
          <Route path="/kalendar" element={user.role === "admin" ? <Navigate to="/" replace /> : <CalendarPage user={user} />} />
          <Route path="/statystyka" element={user.role === "superchief" || user.role === "chief" ? <StatsPage /> : <Navigate to="/" replace />} />
          <Route path="/zvirka" element={user.reconcile ? <ReconcilePage /> : <Navigate to="/" replace />} />
          <Route path="/maket" element={<Navigate to="/" replace />} />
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
    </div>
    </ShowDocProvider>
    </UndoProvider>
    </LiveProvider>
    </ConfirmProvider>
  );
}

/** Each role's own first page (redesign.md, rule 6). */
function Desk({ user }: { user: User }) {
  if (user.role === "superchief") return <SuperDesk user={user} />;
  if (user.role === "chief") return <ChiefDesk user={user} />;
  if (user.role === "user") return <WorkerDesk user={user} />;
  return <Registry user={user} />;
}

function Badge({ n, label }: { n: number; label: string }) {
  if (!n) return null;
  return (
    <span className="count" aria-label={`${label}: ${n}`}>
      {n}
    </span>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? "")
    .join("")
    .toUpperCase();

/** The header (stage1-shell.md, rule 6): sections by role; the name opens Довідка, пароль, Вийти. */
function Header({ user, onLogout, onProfile }: { user: User; onLogout: () => void; onProfile: () => void }) {
  const attention = useAttention(user.role === "admin");
  const { pathname } = useLocation();
  const [menu, setMenu] = useState(false);
  const [help, setHelp] = useState(false);
  const [proposing, setProposing] = useState(false);
  const [sent, setSent] = useState(false);
  const [profile, setProfile] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F1") {
        e.preventDefault();
        setHelp(true);
      }
      if (e.key === "Escape") setMenu(false);
      // «/» puts the cursor into the page's search, unless one is typing (stage1-shell.md, rule 15)
      const t = e.target as HTMLElement;
      const typing = t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName);
      if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const box = document.querySelector<HTMLInputElement>(".dialog input[data-search]") ?? document.querySelector<HTMLInputElement>("input[data-search]");
        if (box) {
          e.preventDefault();
          box.focus();
        }
      }
    };
    const onClick = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, []);

  const closeHelp = useCallback(() => setHelp(false), []);
  const pick = (go: () => void) => () => {
    setMenu(false);
    go();
  };
  return (
    <header className="head">
      <NavLink to="/" className="brand" aria-label="Діловод, документи">
        <Logo />
        <b>Діловод</b>
      </NavLink>
      <nav className="nav" aria-label="Розділи">
        {/* a page per role (stage2-roles.md, rule 1): the first one is the role's own work */}
        <NavLink to="/" end>
          {MAIN_LABEL[user.role]}
        </NavLink>
        {user.role !== "admin" && <NavLink to="/reiestr">Реєстр</NavLink>}
        {user.role !== "admin" && <NavLink to="/spravy">Справи</NavLink>}
        {user.role !== "admin" && <NavLink to="/kalendar">Календар</NavLink>}
        {(user.role === "superchief" || user.role === "chief") && <NavLink to="/statystyka">Звіт</NavLink>}
        {user.reconcile && <NavLink to="/zvirka">Звірка</NavLink>}
        {user.role === "admin" && (
          <NavLink to="/admin" className={({ isActive }) => (isActive || pathname.startsWith("/admin/") ? "active" : "")}>
            Адміністрування
            <Badge n={attention.failed_logins + attention.errors} label="невдалі входи й нові помилки" />
          </NavLink>
        )}
      </nav>
      <span className="spacer" />
      <Finder user={user} />
      {user.role !== "admin" && <Bell />}
      <div className="me-wrap" ref={wrap}>
        <button type="button" className="me" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
          <span className="avatar" aria-hidden="true">
            {initials(user.name)}
          </span>
          <span>
            <b>{user.name}</b>
            <small>{user.role_label}</small>
          </span>
          <Icon name="down" size={12} />
        </button>
        {menu && (
          <div className="me-menu" role="menu">
            <div className="who">
              {user.name}
              <br />
              логін {user.login}
            </div>
            <button role="menuitem" onClick={pick(() => setHelp(true))}>
              <Icon name="help" size={18} />
              Довідка <kbd>F1</kbd>
            </button>
            {/* 30.12: no profile page; changing one's own password stays reachable */}
            <button role="menuitem" onClick={pick(() => setProfile(true))}>
              <Icon name="user" size={18} />
              Мої дані й пароль
            </button>
            <button role="menuitem" onClick={pick(() => setProposing(true))}>
              <Icon name="bulb" size={18} />
              Запропонувати зміну
            </button>
            <button role="menuitem" onClick={pick(onLogout)}>
              <Icon name="logout" size={18} />
              Вийти
            </button>
          </div>
        )}
      </div>
      {help && <HelpDrawer onClose={closeHelp} />}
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
    </header>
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
