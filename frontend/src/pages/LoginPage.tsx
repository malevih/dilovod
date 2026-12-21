/* Sign-in page: login and password, the program version. */
import { useState, type FormEvent } from "react";
import { api, ApiError, type User } from "../api";
import { Icon, Spinner } from "../components/ui";
import { VersionPill } from "../components/Version";

const okMark = (
  <span className="mark" style={{ background: "var(--ok-fill)" }}>
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M2 5.2l2 2L8 3" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </span>
);

export default function LoginPage({ onLogin }: { onLogin: (user: User) => void }) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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
    <div className="login">
      <section className="login-art" aria-hidden="true">
        <div className="brand" style={{ padding: 0 }}>
          <span className="brand-mark" style={{ width: 40, height: 40, borderRadius: 12 }}>
            <Icon name="check" size={22} width={2.2} />
          </span>
          <b style={{ fontSize: 20 }}>dilovod</b>
          <VersionPill />
        </div>
        <div className="login-sheet-wrap">
          <div className="login-sheet-back" />
          <div className="login-sheet">
            <div className="line" style={{ alignSelf: "flex-end", width: 120 }} />
            <div className="line" style={{ alignSelf: "flex-end", width: 90 }} />
            <div style={{ textAlign: "center", fontSize: 12, fontWeight: 700, margin: "10px 0 4px" }}>РАПОРТ</div>
            <div className="sheet-row"><div className="line" style={{ width: 70 }} /><span className="slot">Сервер</span><div className="line" style={{ flex: 1 }} />{okMark}</div>
            <div className="line" />
            <div className="sheet-row"><div className="line" style={{ width: 40 }} /><span className="slot">48820000-2</span><div className="line" style={{ flex: 1 }} />{okMark}</div>
            <div className="line" style={{ width: "85%" }} />
            <div className="sheet-row"><div className="line" style={{ width: 90 }} /><span className="slot">2 200 000,00</span><div className="line" style={{ flex: 1 }} />{okMark}</div>
            <div className="line" />
            <div className="sheet-row"><div className="line" style={{ width: 60 }} /><span className="slot" style={{ boxShadow: "0 0 0 2px var(--err-fill)" }}>1110</span><div className="line" style={{ flex: 1 }} /><span className="mark" style={{ background: "var(--err-fill)", color: "#fff", fontSize: 11, fontWeight: 700 }}>!</span></div>
            <div style={{ margin: "-2px 0 2px 66px", fontSize: 11, color: "var(--err)", fontWeight: 600 }}>КЕКВ у рапорті: 1100</div>
            <div className="line" style={{ width: "70%" }} />
            <div className="line" />
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 14 }}><div className="line" style={{ width: 110 }} /><span className="slot">ШЕВЧУК С.</span></div>
          </div>
        </div>
        <div style={{ maxWidth: 460 }}>
          <div style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.3 }}>Кожне жовте поле шаблону звіряється з рапортом</div>
          <div style={{ fontSize: 14, color: "#B7C4DF", marginTop: 8, lineHeight: 1.5 }}>
            Суми, коди, дати й підписи у всіх документах пакета перевіряються ще до того, як їх побачить погоджувач.
          </div>
        </div>
      </section>

      <section className="login-form">
        <form onSubmit={submit} style={{ width: "100%", maxWidth: 380, display: "flex", flexDirection: "column", gap: 20 }}>
          <div>
            <h1 style={{ fontSize: 26 }}>Вхід</h1>
            <p style={{ margin: "6px 0 0", color: "var(--muted)" }}>Обліковий запис видає адміністратор.</p>
          </div>
          <label className="field">
            Логін
            <span className="box">
              <span className="ic"><Icon name="user" /></span>
              <input value={login} onChange={(e) => setLogin(e.target.value)} placeholder="ваш логін" autoComplete="username" autoFocus required aria-invalid={!!error} aria-describedby={error ? "login-err" : undefined} />
            </span>
          </label>
          <label className="field">
            Пароль
            <span className="box">
              <span className="ic"><Icon name="lock" /></span>
              <input
                type={show ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyUp={(e) => setCaps(e.getModifierState("CapsLock"))}
                placeholder="пароль"
                autoComplete="current-password"
                required
                aria-invalid={!!error}
                aria-describedby={error ? "login-err" : undefined}
              />
              <button type="button" className="eye" aria-label={show ? "Сховати пароль" : "Показати пароль"} aria-pressed={show} onClick={() => setShow(!show)}>
                <Icon name={show ? "eye" : "eyeOff"} />
              </button>
            </span>
            {caps && <span style={{ fontSize: 12, fontWeight: 500, color: "var(--warn)" }}>Увімкнено Caps Lock</span>}
          </label>
          {error && (
            <div id="login-err" className="alert err" role="alert">
              <b>!</b>
              <span>{error}</span>
            </div>
          )}
          <button className="btn1" style={{ height: 48, borderRadius: 12, fontSize: 15 }} disabled={busy} aria-busy={busy}>
            {busy && <Spinner />}
            {busy ? "Перевіряємо…" : "Увійти"}
          </button>
          <p style={{ margin: "-6px 0 0", textAlign: "center", fontSize: 13, color: "var(--muted)" }}>Забули пароль? Зверніться до адміністратора.</p>
        </form>
        <p style={{ margin: 0, maxWidth: 380, width: "100%", color: "var(--muted)", fontSize: 12 }}>
          Сеанс діє робочий день (у адміністратора — 2 години). Кожен вхід записується в журнал аудиту.
        </p>
      </section>
    </div>
  );
}
