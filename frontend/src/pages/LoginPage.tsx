/* Sign-in page (stage1-shell.md, rule 7): light, centred — not ProCheck's dark split. */
import { useState, type FormEvent } from "react";
import { api, ApiError, type User } from "../api";
import { ClearButton, Icon, Logo, Spinner } from "../components/ui";
import { VersionPill } from "../components/Version";

// the tape at the bottom: what Діловод keeps, in its own words; decoration only
const TAPE = ["вх. № 1247 · До виконання · 29.01", "№ 13/412 · Довідка щодо звітності", "справа 07-15 · т. 2 · арк. 215–217", "вх. № 1246 · Мельник А. → Коваль Д.", "вх. № 1245 · Доповісти · 10.01", "справа 02-11 · т. 1", "№ 13/413 · Наказ про чергування"];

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
    <div className="login2">
      <main className="login2-main">
        <div className="login2-col">
          <div className="login2-brand">
            <Logo size={64} draw />
            <div>
              <b>Діловод</b>
              <small>вхідні · підготовлені · справи</small>
            </div>
          </div>
          <form onSubmit={submit} aria-label="Вхід">
            <h1 className="sr-only">Вхід до Діловода</h1>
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
            <p style={{ margin: 0, fontSize: 14, color: "var(--ink-2)", lineHeight: 1.5 }}>
              Обліковий запис видає адміністратор. Забули пароль — він скине його. Кожен вхід записується в журнал.
            </p>
          </form>
        </div>
      </main>
      <div className="login2-tape" aria-hidden="true">
        <div>
          {[...TAPE, ...TAPE].map((t, i) => (
            <span key={i}>{t}</span>
          ))}
        </div>
      </div>
      <span className="login2-version">
        <VersionPill />
      </span>
    </div>
  );
}
