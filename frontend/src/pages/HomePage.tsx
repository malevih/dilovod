/* Головна: until the documents arrive (PLAN.md, stage 3) — who is signed in and what comes next. */
import { useEffect } from "react";
import type { User } from "../api";

export default function HomePage({ user }: { user: User }) {
  useEffect(() => {
    document.title = "dilovod";
  }, []);
  return (
    <section className="page">
      <h1 id="page-title" tabIndex={-1}>
        Вітаємо, {user.name}
      </h1>
      <p style={{ color: "var(--muted)" }}>
        Ви увійшли як {user.role_label}. Облік вхідних і підготовлених документів з'явиться тут найближчим часом.
      </p>
    </section>
  );
}
