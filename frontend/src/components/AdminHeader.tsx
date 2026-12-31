/* «Адміністрування» (1.7.0, mockup 13.11): one menu item for the admin, its pages as tabs under one
   title. Each tab page puts its own buttons here (children); «Користувачі» comes first. */
import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { useAttention } from "../menuNumbers";

export const ADMIN_TABS = [
  { to: "/admin/korystuvachi", label: "Користувачі" },
  { to: "/admin/dovidnyky", label: "Грифи і списки" },
  { to: "/admin/audit", label: "Журнал аудиту" },
  { to: "/admin/pomylky", label: "Помилки" },
  { to: "/admin/propozytsii", label: "Пропозиції" },
] as const;

export function AdminHeader({ children }: { children?: ReactNode }) {
  const attention = useAttention(true);
  const counts: Record<string, [number, "err" | "grey", string]> = {
    "/admin/audit": [attention.failed_logins, "err", "непереглянуті невдалі входи"],
    "/admin/pomylky": [attention.errors, "grey", "нові помилки програми"],
    "/admin/propozytsii": [attention.proposals, "grey", "нові пропозиції"],
  };
  return (
    <header className="topbar with-tabs">
      <div>
        <h1 id="page-title" tabIndex={-1}>
          Адміністрування
        </h1>
      </div>
      <span className="spacer" />
      {children}
      <nav className="tabs" aria-label="Адміністрування">
        {ADMIN_TABS.map((tab) => {
          const [n, tone, label] = counts[tab.to] ?? [0, "grey", ""];
          return (
            <NavLink key={tab.to} to={tab.to}>
              {tab.label}
              {n > 0 && (
                <span className={`tcount ${tone}`} aria-label={`${label}: ${n}`}>
                  {n}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>
    </header>
  );
}
