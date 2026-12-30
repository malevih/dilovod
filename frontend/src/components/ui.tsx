// Small pieces shared by every page; they look exactly like the agreed mockup.
import { useCallback, useEffect, useId, useRef, useState, type HTMLAttributes, type ReactNode } from "react";
import { pageWindow } from "../lib";

/* --- icons (inline SVG: offline, no icon font) ------------------------------------ */

export type IconName =
  | "check"
  | "overview"
  | "list"
  | "shield"
  | "plus"
  | "upload"
  | "download"
  | "search"
  | "x"
  | "file"
  | "lock"
  | "user"
  | "eye"
  | "eyeOff"
  | "more"
  | "edit"
  | "trash"
  | "users"
  | "audit"
  | "alert"
  | "panel"
  | "logout"
  | "msg"
  | "back"
  | "chevron"
  | "down"
  | "calendar"
  | "help"
  | "bell"
  | "chart"
  | "bulb";

const PATHS: Record<IconName, ReactNode> = {
  check: (
    <>
      <path d="M9 11l3 3L22 4" />
      <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
    </>
  ),
  overview: (
    <>
      <rect x="3" y="3" width="7" height="9" />
      <rect x="14" y="3" width="7" height="5" />
      <rect x="14" y="12" width="7" height="9" />
      <rect x="3" y="16" width="7" height="5" />
    </>
  ),
  list: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M8 13h8M8 17h5" />
    </>
  ),
  shield: <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  upload: (
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="M17 8l-5-5-5 5" />
      <path d="M12 3v12" />
    </>
  ),
  download: (
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="M7 10l5 5 5-5" />
      <path d="M12 15V3" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </>
  ),
  x: <path d="M18 6L6 18M6 6l12 12" />,
  file: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
    </>
  ),
  eye: (
    <>
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
      <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
      <path d="M1 1l22 22" />
    </>
  ),
  audit: (
    <>
      <path d="M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1z" />
      <path d="M16 6h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2" />
      <path d="M8 12h8M8 16h5" />
    </>
  ),
  alert: (
    <>
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
      <path d="M12 9v4M12 17h.01" />
    </>
  ),
  panel: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
    </>
  ),
  logout: (
    <>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5M21 12H9" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.3c2.1.8 3.5 2.8 3.5 5.7" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1.2" />
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="19" cy="12" r="1.2" />
    </>
  ),
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
    </>
  ),
  msg: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  back: <path d="M19 12H5M12 19l-7-7 7-7" />,
  chevron: <path d="M9 6l6 6-6 6" />,
  down: <path d="M6 9l6 6 6-6" />,
  calendar: <path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" />,
  chart: (
    <>
      <path d="M3 3v18h18" />
      <path d="M8 17v-5M13 17V8M18 17v-9" />
    </>
  ),
  bulb: (
    <>
      <path d="M9 18h6M10 22h4" />
      <path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2V17h6v-.3c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6" />
      <path d="M12 17h.01" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.7 21a2 2 0 0 1-3.4 0" />
    </>
  ),
  trash: (
    <>
      <path d="M3 6h18" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <path d="M5 6l1 14a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-14" />
    </>
  ),
};

export function Icon({ name, size = 18, width = 2 }: { name: IconName; size?: number; width?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}

/* --- buttons ----------------------------------------------------------------------- */

/** Two to four views of one list, as in Еталон: a grey track, the picked one white; the white
 *  slides to the new pick. */
export function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  const at = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div className="seg2" role="group" aria-label={label} style={{ ["--n" as string]: options.length, ["--at" as string]: at }}>
      <i aria-hidden="true" />
      {options.map((o) => (
        <button key={o.value} type="button" className={o.value === value ? "on" : undefined} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** The mark: a sheet with lines and the blue stamp (mockup 30.12). Colours from theme.css. */
export function Logo({ size = 30, draw = false }: { size?: number; draw?: boolean }) {
  return (
    <svg width={(size * 26) / 30} height={size} viewBox="0 0 26 30" aria-hidden="true" className={draw ? "logo draw" : "logo"}>
      <path d="M1 1h17l7 7v21H1z" fill="var(--ink)" />
      <path d="M18 1v7h7z" fill="var(--ink-3)" />
      <path className="lines" d="M6 13h14M6 18h14M6 23h8" stroke="var(--panel)" strokeWidth="2" pathLength={1} />
      <rect className="stamp" x="17" y="21" width="5" height="5" fill="var(--accent)" />
    </svg>
  );
}

export function ClearButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="clear" aria-label={label} onClick={onClick}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" stroke="currentColor" strokeWidth="1.6">
        <path d="M1 1l8 8M9 1 1 9" />
      </svg>
    </button>
  );
}

export function TrashButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="trash" aria-label={label} title="Прибрати файл" onClick={onClick}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <g className="lid">
          <path d="M3 6h18" />
          <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
        </g>
        <path d="M5 6l1 14a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-14" />
        <path d="M10 11v6M14 11v6" />
      </svg>
    </button>
  );
}

export function Spinner({ dark = false }: { dark?: boolean }) {
  return <span className={dark ? "spin dark" : "spin"} aria-hidden="true" />;
}

export function Loading({ text = "Завантаження…" }: { text?: string }) {
  return (
    <div className="loading" role="status">
      <Spinner dark />
      {text}
    </div>
  );
}

/* --- search box with the clear button ---------------------------------------------- */

export function SearchBox({
  value,
  onChange,
  placeholder,
  label,
  width = 340,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
  width?: number;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <label className="search" style={{ flex: `0 1 ${width}px` }}>
      <Icon name="search" size={16} />
      <input
        ref={input}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        data-search=""
      />
      {value && (
        <ClearButton
          label="Очистити пошук"
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
        />
      )}
    </label>
  );
}

/* --- sortable column header --------------------------------------------------------- */

export type SortDir = 1 | -1;

export function SortHeader({
  label,
  active,
  dir,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  onClick: () => void;
}) {
  const up = active ? (dir > 0 ? "var(--ink)" : "transparent") : "var(--line-strong)";
  const down = active ? (dir < 0 ? "var(--ink)" : "transparent") : "var(--line-strong)";
  return (
    <th aria-sort={active ? (dir > 0 ? "ascending" : "descending") : "none"}>
      <button type="button" className="sort" onClick={onClick}>
        {label}
        <svg width="10" height="12" viewBox="0 0 10 12" aria-hidden="true">
          <path d="M2 4.5L5 1.5L8 4.5" fill="none" stroke={up} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M2 7.5L5 10.5L8 7.5" fill="none" stroke={down} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </th>
  );
}

export function useSort<K extends string>(initial: K, initialDir: SortDir = -1) {
  const [sort, setSort] = useState<{ key: K; dir: SortDir }>({ key: initial, dir: initialDir });
  const toggle = (key: K) =>
    setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as SortDir) : 1 }));
  return { ...sort, toggle };
}

export function compare(a: string | number, b: string | number): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "uk");
}

/* --- pagination: from 20, with 20 / 50 / 100 (agreed 24.10) -------------------------- */

const PAGE_SIZES = [20, 50, 100] as const;
const PAGE_KEY = "dilovod.page-size";

/** Pages of a long list: «1–20 з 134», ‹ 1 … 4 5 6 … 25 ›, and 20 · 50 · 100 rows, remembered. */
export function usePages<T>(rows: T[]) {
  const [size, setSizeState] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(PAGE_KEY));
      return (PAGE_SIZES as readonly number[]).includes(saved) ? saved : 20;
    } catch {
      return 20; // private mode: not remembered
    }
  });
  const [page, setPage] = useState(0);
  const setSize = (n: number) => {
    setSizeState(n);
    setPage(0);
    try {
      localStorage.setItem(PAGE_KEY, String(n));
    } catch {
      // private mode: just not remembered
    }
  };
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, pages - 1);
  const shown = rows.slice(current * size, current * size + size);
  const footer = (
    <>
      <span className="num pager-count">{rows.length ? `${current * size + 1}–${current * size + shown.length} з ${rows.length}` : "0 з 0"}</span>
      {pages > 1 && (
        <nav className="pager" aria-label="Сторінки">
          <button className="pg" disabled={current === 0} onClick={() => setPage(current - 1)} aria-label="Попередня сторінка">
            ‹
          </button>
          {pageWindow(current, pages).map((i, k) =>
            i === "…" ? (
              <span key={`gap${k}`} className="pg-gap" aria-hidden="true">
                …
              </span>
            ) : (
              <button key={i} className={i === current ? "pg on" : "pg"} onClick={() => setPage(i)} aria-current={i === current ? "page" : undefined} aria-label={`Сторінка ${i + 1}`}>
                {i + 1}
              </button>
            ),
          )}
          <button className="pg" disabled={current === pages - 1} onClick={() => setPage(current + 1)} aria-label="Наступна сторінка">
            ›
          </button>
        </nav>
      )}
      <Seg label="Рядків на сторінці" value={String(size)} onChange={(v) => setSize(Number(v))} options={PAGE_SIZES.map((n) => ({ value: String(n), label: String(n) }))} />
    </>
  );
  const reset = useCallback(() => setPage(0), []);
  return { shown, footer, reset };
}

/* --- modal: focus stays inside; Esc and a click outside close it, but ask first when something
   was changed (stage1-shell.md, rule 8). Only the top one of several open modals hears Esc. --- */

// the order of opening, counted while rendering: a parent renders before the dialog it opens,
// but its effects run after — so the effect order cannot tell which one is on top
let opened = 0;
const openModals = new Set<number>();

export function Modal({
  title,
  subtitle,
  width = 760,
  onClose,
  dirty = false,
  onSave,
  footer,
  children,
  role = "dialog",
}: {
  title: string;
  subtitle?: ReactNode;
  width?: number;
  onClose: () => void;
  /** changed since it opened: closing asks «Закрити без збереження?», and so does closing the tab */
  dirty?: boolean;
  /** Ctrl+Enter */
  onSave?: () => void;
  footer?: ReactNode;
  children: ReactNode;
  role?: "dialog" | "alertdialog";
}) {
  const box = useRef<HTMLDivElement>(null);
  const [order] = useState(() => ++opened);
  const titleId = useId(); // a dialog may open another: each needs its own title id
  const [asking, setAsking] = useState(false);
  const latest = useRef({ onClose, onSave, dirty });
  latest.current = { onClose, onSave, dirty };
  const tryClose = useCallback(() => {
    if (latest.current.dirty) setAsking(true);
    else latest.current.onClose();
  }, []);

  useEffect(() => {
    openModals.add(order);
    const opener = document.activeElement as HTMLElement | null;
    const focusable = () =>
      Array.from(
        box.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
    (focusable().find((el) => el.tagName !== "BUTTON" || !el.classList.contains("x")) ?? box.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (order !== Math.max(...openModals)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        tryClose();
        return;
      }
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && latest.current.onSave) {
        e.preventDefault();
        latest.current.onSave();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        last.focus();
        e.preventDefault();
      } else if (!e.shiftKey && document.activeElement === last) {
        first.focus();
        e.preventDefault();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      openModals.delete(order);
      opener?.focus?.();
    };
  }, [tryClose, order]);

  useEffect(() => {
    if (!dirty) return;
    const keep = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", keep);
    return () => window.removeEventListener("beforeunload", keep);
  }, [dirty]);

  return (
    <div className={role === "alertdialog" ? "overlay center" : "overlay"}>
      <div className="overlay-bg" onClick={tryClose} aria-hidden="true" />
      <div ref={box} className="dialog" role={role} aria-modal="true" aria-labelledby={titleId} style={{ maxWidth: width }} tabIndex={-1}>
        <div className="dialog-head">
          <div style={{ flex: 1 }}>
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="x" aria-label="Закрити" onClick={tryClose}>
            <Icon name="x" size={16} />
          </button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
      {/* in front of the form, not under it: the question must be where the eyes are (30.12) */}
      {asking && (
        <Modal
          title="Закрити без збереження?"
          role="alertdialog"
          width={420}
          onClose={() => setAsking(false)}
          footer={
            <>
              <span className="spacer" />
              <button type="button" className="btn2" autoFocus onClick={() => setAsking(false)}>
                Ні, повернутися
              </button>
              <button type="button" className="btn1 btn-danger" onClick={() => onClose()}>
                Закрити
              </button>
            </>
          }
        >
          <p style={{ margin: 0 }}>Введене не збережеться.</p>
        </Modal>
      )}
    </div>
  );
}

/* --- toast with «Скасувати»: 10 s, paused while the pointer is on it (rule 10) ---------- */

export function Toast({ text, action, onAction, onDone }: { text: string; action?: string; onAction?: () => void; onDone: () => void }) {
  const [hover, setHover] = useState(false);
  useEffect(() => {
    if (hover) return;
    const timer = window.setTimeout(onDone, 10_000);
    return () => window.clearTimeout(timer);
  }, [hover, onDone]);
  return (
    <div className="toast" role="status" aria-live="polite" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      {text}
      {action && <button onClick={onAction}>{action}</button>}
    </div>
  );
}

/* --- drop zone ----------------------------------------------------------------------- */

export function DropZone({
  onFiles,
  big = false,
  title,
  hint,
  accept = ".docx,.doc",
}: {
  onFiles: (files: File[]) => void;
  big?: boolean;
  title: string;
  hint: string;
  accept?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className={`drop${big ? " big" : ""}${over ? " over" : ""}`}
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <span className="drop-icon">
        <Icon name="upload" size={26} width={1.8} />
      </span>
      <span style={{ flex: big ? undefined : 1 }}>
        <span style={{ display: "block", fontSize: big ? 16 : 15, fontWeight: 600 }}>{title}</span>
        <span style={{ display: "block", fontSize: 13, color: "var(--muted)", marginTop: 4 }}>{hint}</span>
      </span>
      {!big && <span className="btn1" style={{ pointerEvents: "none" }}>Вибрати файли</span>}
      <input
        ref={input}
        type="file"
        multiple
        accept={accept}
        hidden
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
    </div>
  );
}

export function Empty({ icon, tone = "blue", title, text, children }: { icon: IconName; tone?: "blue" | "grey" | "green"; title: string; text: ReactNode; children?: ReactNode }) {
  const colors = { blue: ["var(--blue-bg)", "var(--blue)"], grey: ["var(--line-2)", "var(--muted)"], green: ["var(--ok-bg)", "var(--ok-fill)"] }[tone];
  return (
    <div className="empty">
      <span className="empty-icon" style={{ background: colors[0], color: colors[1] }}>
        <Icon name={icon} size={30} width={1.8} />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
      {children}
    </div>
  );
}

/* --- a card that folds (1.4.2) ---------------------------------------------------------- */

const FOLD_KEY = "dilovod.fold.";

/** Folded or not, as the person left it in this browser; ``open`` until he chooses. */
export function useFolded(id: string, open = true): [boolean, (v: boolean) => void] {
  const [shown, setShown] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(FOLD_KEY + id);
      return saved === null ? open : saved === "1";
    } catch {
      return open;
    }
  });
  const set = (v: boolean) => {
    setShown(v);
    try {
      localStorage.setItem(FOLD_KEY + id, v ? "1" : "0");
    } catch {
      // private mode: remembered until the page closes
    }
  };
  return [shown, set];
}

/** The title is the button that folds the card; ``actions`` (a «+ Додати») stay on the right. */
export function FoldCard({
  id,
  title,
  count,
  open = true,
  actions,
  children,
  ...rest
}: {
  id: string;
  title: string;
  count?: number;
  open?: boolean;
  actions?: ReactNode;
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, "title" | "id">) {
  const [shown, setShown] = useFolded(id, open);
  return (
    <section {...rest} className="card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: shown ? 8 : 0, ...rest.style }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <button type="button" className="fold" aria-expanded={shown} onClick={() => setShown(!shown)}>
          <span className={shown ? "fold-mark open" : "fold-mark"} aria-hidden="true">
            <Icon name="chevron" size={14} />
          </span>
          <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{title}</h2>
          {count !== undefined && count > 0 && <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>{count}</span>}
        </button>
        <span className="spacer" />
        {actions}
      </div>
      {shown && children}
    </section>
  );
}

/* --- «⋯» with a small menu (1.4.1): row actions in tables ----------------------------- */

export type MenuItem = { label: string; icon?: IconName; onClick: () => void; danger?: boolean };

/** One quiet «⋯» instead of a row of framed buttons (Дмитрий 11.11). Esc and a click outside close it. */
export function RowMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", esc);
    wrap.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const plain = items.filter((i) => !i.danger);
  const danger = items.filter((i) => i.danger);
  const item = (i: MenuItem) => (
    <button
      key={i.label}
      type="button"
      role="menuitem"
      className={i.danger ? "red" : undefined}
      onClick={() => {
        setOpen(false);
        i.onClick();
      }}
    >
      {i.icon && <Icon name={i.icon} size={16} />}
      {i.label}
    </button>
  );
  return (
    <div ref={wrap} style={{ position: "relative", display: "inline-block" }}>
      <button type="button" className="more row-more" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="more" size={18} width={2.4} />
      </button>
      {open && (
        <div className="menu" role="menu" style={{ top: 38, width: 200, textAlign: "left" }}>
          {plain.map(item)}
          {plain.length > 0 && danger.length > 0 && <hr />}
          {danger.map(item)}
        </div>
      )}
    </div>
  );
}
