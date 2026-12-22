/* «Користувачі»: new user, name and role, new password, block. Passwords are checked when the field is left. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, type Profile, type Role, type User, type UserRow } from "../api";
import { RANKS } from "../lib";
import { Icon, Loading, Modal } from "./ui";

const MIN = 8; // the backend's MIN_PASSWORD
const message = (e: unknown) => (e instanceof ApiError ? e.message : String(e));

/** One password field: lock icon, the eye (closed while hidden), its own hint line. */
function PasswordField({
  id,
  label,
  value,
  onChange,
  onBlur,
  state,
  hint,
  optional = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur: () => void;
  state: "" | "bad" | "good";
  hint: string;
  optional?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <label className="field">
      <span>
        {label} {!optional && <span className="req">*</span>}
      </span>
      <span className={`box small ${state}`}>
        <span className="ic"><Icon name="lock" /></span>
        <input
          type={show ? "text" : "password"}
          value={value}
          placeholder="пароль"
          autoComplete={id === "p0" ? "current-password" : "new-password"}
          required={!optional}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          aria-invalid={state === "bad"}
          aria-describedby={`${id}-msg`}
        />
        <button type="button" className="eye" aria-label={show ? "Сховати пароль" : "Показати пароль"} aria-pressed={show} onClick={() => setShow(!show)}>
          <Icon name={show ? "eye" : "eyeOff"} />
        </button>
      </span>
      <span id={`${id}-msg`} className={`help ${state}`} role={id === "p2" ? "status" : undefined}>
        {hint}
      </span>
    </label>
  );
}

/** Password + repeat; ``ready`` once both are right. ``own``: «Мій профіль» — not required,
the words say «новий». */
function usePasswords(own = false) {
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [left1, setLeft1] = useState(false);
  const [left2, setLeft2] = useState(false);
  const longOk = p1.length >= MIN;
  const same = p2.length > 0 && p1 === p2;
  const bad1 = left1 && p1.length > 0 && !longOk;
  const bad2 = left2 && p2.length > 0 && !same;
  const fields = (
    <>
      <PasswordField
        id="p1"
        label={own ? "Новий пароль" : "Пароль"}
        optional={own}
        value={p1}
        onChange={setP1}
        onBlur={() => setLeft1(true)}
        state={bad1 ? "bad" : longOk ? "good" : ""}
        hint={bad1 ? `Закороткий: ${p1.length} із ${MIN} символів. Додайте ще ${MIN - p1.length}.` : `Щонайменше ${MIN} символів.`}
      />
      <PasswordField
        id="p2"
        label={own ? "Повторіть новий пароль" : "Повторіть пароль"}
        optional={own}
        value={p2}
        onChange={setP2}
        onBlur={() => setLeft2(true)}
        state={bad2 ? "bad" : same ? "good" : ""}
        hint={bad2 ? "Паролі не збігаються. Введіть пароль ще раз." : same ? "✓ Паролі збігаються" : ""}
      />
    </>
  );
  return { password: p1, ready: longOk && same, touched: p1.length + p2.length > 0, fields };
}

function Footer({ label, busyLabel, busy, ready, onCancel, onOk }: { label: string; busyLabel: string; busy: boolean; ready: boolean; onCancel: () => void; onOk: () => void }) {
  return (
    <>
      <span className="spacer" />
      <button type="button" className="btn2" onClick={onCancel}>
        Скасувати
      </button>
      <button type="button" className="btn1" disabled={!ready || busy} aria-busy={busy} onClick={onOk}>
        {busy ? busyLabel : label}
      </button>
    </>
  );
}

/** Roles the web may give; the admin is made only at install time, in the panel. */
const ROLES: [Role, string, string][] = [
  ["user", "Співробітник", "Виконує розписані на нього документи, створює підготовлені."],
  ["chief", "Начальник", "Призначає виконавця і строк відділу, перевіряє виконане."],
  ["superchief", "Суперначальник", "Реєструє вхідні, розписує на начальників, бачить усе."],
];

function RolePicker({ role, onChange }: { role: Role; onChange: (r: Role) => void }) {
  return (
    <div className="field">
      <span>Роль</span>
      <div className="seg2" role="radiogroup" aria-label="Роль">
        {ROLES.map(([id, name]) => (
          <button key={id} type="button" role="radio" aria-checked={role === id} className={role === id ? "on" : ""} onClick={() => onChange(id)}>
            {name}
          </button>
        ))}
      </div>
      <span className="help">{ROLES.find(([id]) => id === role)?.[2]}</span>
    </div>
  );
}

/** Прізвище and ім'я side by side; по батькові is not asked (agreed 05.11). */
function NameFields({ last, first, onLast, onFirst }: { last: string; first: string; onLast: (v: string) => void; onFirst: (v: string) => void }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 12 }}>
      {([["Прізвище", last, onLast, "Коваленко"], ["Ім'я", first, onFirst, "Олена"]] as const).map(([label, value, set, hint]) => (
        <label key={label} className="field">
          <span>
            {label} <span className="req">*</span>
          </span>
          <span className="box small">
            <input value={value} onChange={(e) => set(e.target.value)} placeholder={hint} autoComplete="off" maxLength={64} required />
          </span>
        </label>
      ))}
    </div>
  );
}

/** Звання: a list; «Оберіть звання» while nothing is chosen. */
export function RankField({ value, onChange, required = true }: { value: string; onChange: (v: string) => void; required?: boolean }) {
  return (
    <label className="field">
      <span>
        Звання {required && <span className="req">*</span>}
      </span>
      <select className="sel full rank" value={value} onChange={(e) => onChange(e.target.value)} required={required}>
        {(!value || !required) && <option value="">{required ? "Оберіть звання" : "Без звання"}</option>}
        {RANKS.map((r) => (
          <option key={r} value={r}>{r}</option>
        ))}
      </select>
    </label>
  );
}

export function NewUserDialog({ onClose, onDone }: { onClose: () => void; onDone: (name: string) => void }) {
  const [last, setLast] = useState("");
  const [first, setFirst] = useState("");
  const [login, setLogin] = useState("");
  const [rank, setRank] = useState("");
  const [role, setRole] = useState<Role>("user");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pw = usePasswords();

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const user = await api.createUser(login, pw.password, role, last, first, rank);
      onDone(user.name);
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };

  const ready = !!last.trim() && !!first.trim() && !!rank && !!login.trim() && pw.ready;
  return (
    <Modal
      title="Новий користувач"
      subtitle="Логін і пароль передайте людині особисто."
      width={480}
      onClose={onClose}
      footer={<Footer label="Створити користувача" busyLabel="Створюємо…" busy={busy} ready={ready} onCancel={onClose} onOk={save} />}
    >
      <section className="grp" aria-labelledby="g1">
        <div className="gt" id="g1"><i>1</i>Людина</div>
        <NameFields last={last} first={first} onLast={setLast} onFirst={setFirst} />
        <RankField value={rank} onChange={setRank} />
        <RolePicker role={role} onChange={setRole} />
      </section>
      <section className="grp" aria-labelledby="g2">
        <div className="gt" id="g2"><i>2</i>Вхід</div>
        <label className="field">
          <span>
            Логін <span className="req">*</span>
          </span>
          <span className="box small">
            <span className="ic"><Icon name="user" /></span>
            <input value={login} onChange={(e) => setLogin(e.target.value)} placeholder="напр. kovalenko" autoComplete="off" required aria-describedby="login-help" />
          </span>
          <span id="login-help" className="help">Латиницею, без пробілів. Людина вводитиме його при вході.</span>
        </label>
        {pw.fields}
      </section>
      {error && <div className="alert err" role="alert"><b>!</b><span>{error}</span></div>}
    </Modal>
  );
}

/** Name and role of an existing account. The admin's role is changed only in the panel. */
export function EditUserDialog({ user, onClose, onDone }: { user: UserRow; onClose: () => void; onDone: (name: string) => void }) {
  const [last, setLast] = useState(user.last_name);
  const [first, setFirst] = useState(user.first_name);
  const [rank, setRank] = useState(user.rank ?? "");
  const [role, setRole] = useState<Role>(user.role);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const admin = user.role === "admin";

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const saved = await api.updateUser(user.id, last, first, role, rank || null);
      onDone(saved.name);
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };

  const changed = last.trim() !== user.last_name || first.trim() !== user.first_name || role !== user.role || rank !== (user.rank ?? "");
  return (
    <Modal
      title={`Змінити: ${user.name}`}
      width={480}
      onClose={onClose}
      footer={<Footer label="Зберегти" busyLabel="Зберігаємо…" busy={busy} ready={!!last.trim() && !!first.trim() && (admin || !!rank) && changed} onCancel={onClose} onOk={save} />}
    >
      <NameFields last={last} first={first} onLast={setLast} onFirst={setFirst} />
      <RankField value={rank} onChange={setRank} required={!admin} />
      {admin ? (
        <p className="help" style={{ margin: 0 }}>Роль адміністратора змінюється лише на сервері, у панелі керування.</p>
      ) : (
        <RolePicker role={role} onChange={setRole} />
      )}
      {error && <div className="alert err" role="alert"><b>!</b><span>{error}</span></div>}
    </Modal>
  );
}

export function PasswordDialog({ user, onClose, onDone }: { user: UserRow; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pw = usePasswords();

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await api.setPassword(user.id, pw.password);
      onDone();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Новий пароль для ${user.name}`}
      subtitle="Старий пароль перестане діяти, відкриті сесії цього користувача завершаться."
      width={480}
      onClose={onClose}
      footer={<Footer label="Змінити пароль" busyLabel="Змінюємо…" busy={busy} ready={pw.ready} onCancel={onClose} onOk={save} />}
    >
      <section className="grp">{pw.fields}</section>
      {error && <div className="alert err" role="alert"><b>!</b><span>{error}</span></div>}
    </Modal>
  );
}

export function BlockDialog({ user, onClose, onDone }: { user: UserRow; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const block = async () => {
    setBusy(true);
    setError("");
    try {
      await api.block(user.id);
      onDone();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      role="alertdialog"
      title={`Заблокувати ${user.name}?`}
      subtitle="Людина одразу вийде з системи і не зможе увійти, доки її не розблокують. Її дії в журналі лишаються."
      width={460}
      onClose={onClose}
      footer={
        <>
          <span className="spacer" />
          <button type="button" className="btn2" onClick={onClose}>
            Скасувати
          </button>
          <button type="button" className="btn-del" disabled={busy} onClick={block}>
            {busy ? "Блокуємо…" : "Заблокувати"}
          </button>
        </>
      }
    >
      {error && <div className="alert err" role="alert"><b>!</b><span>{error}</span></div>}
    </Modal>
  );
}

/** «Мій профіль» (1.8): прізвище, ім'я, звання; the password only when it is to change. The
login is the admin's, so it is only named. */
export function ProfileDialog({ me, onClose, onDone }: { me: User; onClose: () => void; onDone: (text: string) => void }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [last, setLast] = useState("");
  const [first, setFirst] = useState("");
  const [rank, setRank] = useState("");
  const [current, setCurrent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pw = usePasswords(true);
  const admin = me.role === "admin";

  useEffect(() => {
    api.profile().then(
      (p) => {
        setProfile(p);
        setLast(p.last_name);
        setFirst(p.first_name);
        setRank(p.rank ?? "");
      },
      (e) => setError(message(e)),
    );
  }, []);

  const named = !!profile && (last.trim() !== profile.last_name || first.trim() !== profile.first_name || rank !== (profile.rank ?? ""));
  const passwordWanted = pw.touched || current.length > 0;
  const ready = !!profile && !!last.trim() && !!first.trim() && (admin || !!rank) && (named || passwordWanted) && (!passwordWanted || (pw.ready && current.length > 0));

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      if (named) await api.saveProfile(last, first, rank || null);
      if (passwordWanted) await api.changeOwnPassword(current, pw.password);
      onDone(passwordWanted ? "Профіль збережено, пароль змінено" : "Профіль збережено");
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Мій профіль"
      subtitle={profile ? `Логін ${profile.login} змінює адміністратор.` : undefined}
      width={480}
      onClose={onClose}
      footer={<Footer label="Зберегти" busyLabel="Зберігаємо…" busy={busy} ready={ready} onCancel={onClose} onOk={save} />}
    >
      {!profile && !error && <Loading />}
      {profile && (
      <>
      <section className="grp" aria-labelledby="pg1">
        <div className="gt" id="pg1"><i>1</i>Людина</div>
        <NameFields last={last} first={first} onLast={setLast} onFirst={setFirst} />
        <RankField value={rank} onChange={setRank} required={!admin} />
      </section>
      <section className="grp" aria-labelledby="pg2">
        <div className="gt" id="pg2"><i>2</i>Пароль</div>
        <p className="help" style={{ margin: "-4px 0 0" }}>Лише якщо хочете змінити. Інші ваші сеанси завершаться.</p>
        <PasswordField id="p0" label="Поточний пароль" value={current} onChange={setCurrent} onBlur={() => undefined} state="" hint="" optional />
        {pw.fields}
      </section>
      {/* 1.8.1: «Мої сеанси» moved here from under the name in the menu */}
      <section className="grp" aria-labelledby="pg3">
        <div className="gt" id="pg3"><i>3</i>Сеанси</div>
        <p className="help" style={{ margin: "-4px 0 0" }}>
          Де ви зараз у системі: <Link to="/seansy" onClick={onClose}>Мої сеанси</Link>
        </p>
      </section>
      </>
      )}
      {error && <div className="alert err" role="alert"><b>!</b><span>{error}</span></div>}
    </Modal>
  );
}
