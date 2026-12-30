/* Sign-in page (stage1-shell.md, rule 7; login 14 on the design canvas, 30.12): a case on a dark
   desk; its cover swings round behind the sheet, leaving the sign-in. */
import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type User } from "../api";
import { ClearButton, Icon, Logo, Spinner } from "../components/ui";
import { VersionPill } from "../components/Version";

// the living journal behind the case: made-up rows, never real documents before sign-in
const WHO = ["Коваль Д.", "Ткач О.", "Мельник А.", "Шевченко А.", "Бондар І.", "Савчук Т.", "Гнатюк В."];
const RES = ["До виконання", "Доповісти", "До відома", "Опрацювати", "Підготувати відповідь"];
const FROM = ["Міністерство оборони", "Генеральний штаб", "Командування СП", "Головне управління", "в/ч А0000", "Кабінет Міністрів"];
const JOURNAL = Array.from({ length: 34 }, (_, i) => [`вх. № ${1300 - i}`, `${String(((i * 7) % 28) + 1).padStart(2, "0")}.12`, FROM[i % FROM.length], RES[(i * 3) % RES.length], WHO[(i * 5) % WHO.length]]);

export default function LoginPage({ onLogin }: { onLogin: (user: User) => void }) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // the cover is out of the way at once when someone starts typing: no waiting for the motion
  const [open, setOpen] = useState(false);

  const [away, setAway] = useState(false);
  useEffect(() => {
    const look = () => setAway(document.hidden || !document.hasFocus());
    look();
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    window.addEventListener("blur", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
      window.removeEventListener("blur", look);
    };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      onLogin(await api.login(login, password));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Щось пішло не так. Спробуйте ще раз.");
      setBusy(false);
    }
  };

  return (
    <div className={open || away ? "login3 still" : "login3"}>
      <div className="login3-desk" aria-hidden="true">
        <div className="login3-journal">
          {JOURNAL.map((r, i) => (
            <div key={i} className="login3-row">
              {r.map((c, j) => (
                <span key={j}>{c}</span>
              ))}
            </div>
          ))}
        </div>
        <div className="login3-fade" />
        <div className="login3-word">Діловод · Діловод</div>
      </div>
      <div className="login3-brand">
        <svg width="26" height="30" viewBox="0 0 26 30" aria-hidden="true">
          <path d="M1 1h17l7 7v21H1z" fill="var(--panel)" />
          <path d="M18 1v7h7z" fill="var(--ink-3)" />
          <path d="M6 13h14M6 18h14M6 23h8" stroke="var(--desk)" strokeWidth="2" />
          <rect x="17" y="21" width="5" height="5" fill="var(--accent)" />
        </svg>
        <b>Діловод</b>
      </div>
      <span className="login3-version">
        <VersionPill />
      </span>
      <div className={open ? "book open" : "book"} onKeyDown={() => setOpen(true)} onPointerDown={() => setOpen(true)}>
        <div className="book-spine" aria-hidden="true">
          <i style={{ top: 150 }} />
          <i style={{ top: 440 }} />
        </div>
        <form className="book-page" onSubmit={submit} aria-label="Вхід">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
            <div>
              <div className="muted">облік документів</div>
              <h1>Вхід</h1>
            </div>
            <i className="stamp-sq" aria-hidden="true" />
          </div>
          <label className="field">
            Логін
            <span className="box">
              <input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoFocus required aria-invalid={!!error} aria-describedby={error ? "login-err" : undefined} />
              {login && <ClearButton label="Очистити логін" onClick={() => setLogin("")} />}
            </span>
          </label>
          <label className="field">
            Пароль
            <span className="box">
              <input
                type={show ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyUp={(e) => setCaps(e.getModifierState("CapsLock"))}
                autoComplete="current-password"
                required
                aria-invalid={!!error}
                aria-describedby={error ? "login-err" : undefined}
              />
              <button type="button" className="eye" aria-label={show ? "Сховати пароль" : "Показати пароль"} aria-pressed={show} onClick={() => setShow(!show)}>
                <Icon name={show ? "eye" : "eyeOff"} />
              </button>
            </span>
            {caps && <span className="field-error">Увімкнено Caps Lock</span>}
          </label>
          {error && (
            <div id="login-err" className="alert err" role="alert">
              <span>{error}</span>
            </div>
          )}
          <button className="login2-go" disabled={busy} aria-busy={busy}>
            <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {busy && <Spinner />}
              {busy ? "Перевіряємо…" : "Увійти"}
            </span>
            <span aria-hidden="true">↵</span>
          </button>
          <p className="muted" style={{ margin: "auto 0 0", fontSize: 14, lineHeight: 1.5 }}>
            Обліковий запис видає адміністратор. Забули пароль — він скине його.
          </p>
        </form>
        <div className="book-cover" aria-hidden="true">
          <div className="book-back" />
          <div className="book-front">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div>
                <div className="muted">облік документів</div>
                <b className="title">
                  Справа
                  <br />
                  «Вхід»
                </b>
              </div>
              <i className="stamp-sq" style={{ width: 40, height: 40 }} />
            </div>
            <div className="book-line" style={{ marginTop: 24 }}>
              <span>Розпочато</span>
              <b>{new Date().toLocaleDateString("uk-UA")}</b>
              <span style={{ marginLeft: "auto" }}>Том</span>
              <b>1</b>
            </div>
            <div className="book-line">
              <span>Зберігати</span>
              <b>постійно</b>
            </div>
            <div style={{ marginTop: "auto", display: "flex", alignItems: "center", gap: 12 }}>
              <Logo size={36} />
              <b style={{ fontSize: 22 }}>Діловод</b>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
