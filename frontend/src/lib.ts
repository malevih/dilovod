/* Shared formats: dates, session limits, ranks. */
import type { Role } from "./api";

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
    ? "Сеанс адміністратора триває до 2 годин; 15 хвилин без дій — і dilovod попросить увійти знову."
    : "Сеанс триває робочий день (12 годин); година без дій — і dilovod попросить увійти знову.";
}

/** 1.8: officers up to полковник (backend domain/users.py RANKS, the same order). */
export const RANKS = ["молодший лейтенант", "лейтенант", "старший лейтенант", "капітан", "майор", "підполковник", "полковник"];
