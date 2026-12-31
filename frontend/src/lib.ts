/* Shared formats: dates, session limits, ranks. */
import type { Doc, Role } from "./api";

/** «сьогодні, 15:51», «вчора, 17:05», «22.10, 14:12». */
export function when(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  const time = date.toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - day.getTime()) / 86_400_000);
  if (days === 0) return `сьогодні, ${time}`;
  if (days === 1) return `вчора, ${time}`;
  const dm = date.toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit" });
  return `${dm}, ${time}`;
}

/** The same limits as ``domain/sessions.py``: said to the person, decided by the server. */
export function limitsText(role: Role): string {
  return role === "admin"
    ? "Сеанс адміністратора триває до 2 годин; 15 хвилин без дій — і Діловод попросить увійти знову."
    : "Сеанс триває робочий день (12 годин); година без дій — і Діловод попросить увійти знову.";
}

/** 1.8: officers up to полковник (backend domain/users.py RANKS, the same order). */
export const RANKS = ["молодший лейтенант", "лейтенант", "старший лейтенант", "капітан", "майор", "підполковник", "полковник"];

/* --- dates as the API gives them (ISO «2026-12-30») and as people write them («30.12.2026») --- */

const pad = (n: number) => String(n).padStart(2, "0");
export const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Local midnight of an ISO day (``new Date("2026-12-30")`` would be UTC). */
export const dateOf = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const todayIso = () => isoOf(new Date());
export const dmy = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join(".") : "—");
export const addDays = (iso: string, n: number) => {
  const d = dateOf(iso);
  d.setDate(d.getDate() + n);
  return isoOf(d);
};
/** Whole days from today: negative — already past. */
export const daysLeft = (iso: string) => Math.round((dateOf(iso).getTime() - dateOf(todayIso()).getTime()) / 86_400_000);

/** «30.12.2026» → ISO; ``null`` while incomplete; ``"bad"`` for a day that does not exist. */
export function parseDmy(text: string): string | null | "bad" {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? isoOf(date) : "bad";
}

/** Digits typed or pasted → «дд.мм.рррр» with the dots put in. */
export function maskDmy(text: string): string {
  const digits = text.replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join(".");
}

/** Document numbers are always written with the sign (stage1-shell.md, rule 3). */
export const docNo = (number: string) => `№ ${number}`;

/** What went wrong, in the words the server or the browser gave. */
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The first page of each role (stage2-roles.md, rule 1): its own main work. */
export const MAIN_LABEL: Record<Role, string> = { superchief: "Робочий стіл", chief: "Робочий стіл", user: "Робочий стіл", admin: "Реєстр" };

/** At most seven buttons: the first, the last, the current with its neighbours, «…» between. */
export function pageWindow(current: number, pages: number): (number | "…")[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i);
  const middle = [current - 1, current, current + 1].filter((i) => i > 0 && i < pages - 1);
  if (current <= 2) middle.push(1, 2, 3);
  if (current >= pages - 3) middle.push(pages - 4, pages - 3, pages - 2);
  const keep = [...new Set([0, ...middle, pages - 1])].filter((i) => i >= 0 && i < pages).sort((x, y) => x - y);
  return keep.flatMap((i, k) => (k && i - keep[k - 1] > 1 ? (["…", i] as const) : ([i] as const)));
}

/** «Календар» (stages4-7.md, rule 5): the deadline that counts. */
export const dueOf = (d: Doc) => d.dept_deadline ?? d.super_deadline;
/** Overdue: past the deadline and not yet handed in for review. */
export const lateDoc = (d: Doc) => d.state !== "review" && daysLeft(dueOf(d)) < 0;
/** «Сьогодні», «Завтра» or the date. */
export const nearDay = (iso: string) => ({ 0: "Сьогодні", 1: "Завтра" })[daysLeft(iso)] ?? dmy(iso);
/** Who has the document now: whose turn it is. */
export function holder(d: Doc): string {
  if (d.state === "unassigned") return d.addressees.map((p) => p.name).join(", ") || "—";
  if (d.state === "work") return d.executor?.name ?? "—";
  if (d.state === "review") return d.chief?.name ?? "суперначальник";
  return d.filing?.location_label ?? "—"; // the paper itself: where it lies
}
export type Look = "wait" | "late" | "review" | "work" | "closed" | "made";
/** What the row shows (stage1-shell.md, rule 1): red only for прострочено, yellow only for «без виконавця». */
export function look(d: Doc): { kind: Look; label: string; order: number } {
  if (d.state === "prepared") return { kind: "made", label: "Підготовлено", order: 5 };
  if (d.state === "closed") return { kind: "closed", label: "Закрито", order: 6 };
  if (d.state === "review") return { kind: "review", label: "На перевірці", order: 3 };
  if (d.state === "unassigned") return { kind: "wait", label: "Без виконавця", order: 1 };
  return lateDoc(d) ? { kind: "late", label: "Прострочено", order: 2 } : { kind: "work", label: "В роботі", order: 4 };
}
/** An open urgent one goes before everything (stages4-7.md, rule 2). */
export const lookOrder = (d: Doc) => (d.urgent && d.state !== "closed" ? 0 : look(d).order);
/** «121 документ», «5 документів». */
/** «1 людина», «3 людини», «5 людей». */
export const peopleCount = (n: number) => {
  const form = new Intl.PluralRules("uk").select(n);
  return `${n} ${form === "one" ? "людина" : form === "few" ? "людини" : "людей"}`;
};
export const documentsCount = (n: number) => {
  const form = new Intl.PluralRules("uk").select(n);
  return `${n} ${form === "one" ? "документ" : form === "few" ? "документи" : "документів"}`;
};
export type Period = "week" | "month" | "quarter" | "year";
/** «Статистика» (rule 9): the calendar week, month, quarter or year that holds ``today``. */
export function periodOf(kind: Period, today: string): [string, string] {
  const d = dateOf(today);
  if (kind === "week") {
    const start = addDays(today, -((d.getDay() + 6) % 7));
    return [start, addDays(start, 6)];
  }
  const months = { month: 1, quarter: 3, year: 12 }[kind];
  const first = Math.floor(d.getMonth() / months) * months;
  return [isoOf(new Date(d.getFullYear(), first, 1)), isoOf(new Date(d.getFullYear(), first + months, 0))];
}

const long = new Intl.DateTimeFormat("uk-UA", { weekday: "long", day: "numeric", month: "long" });
/** «середа, 30 грудня». */
export const longDay = (iso: string) => long.format(dateOf(iso));
export const longToday = () => longDay(todayIso());
