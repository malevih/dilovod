/* The card of one document, beside the list (docs/contracts/redesign.md, rule 10): where it is
   now, what this person may do with it, what is known about it, its journal. Who may do what is
   decided by the server; the parts here only hide what would certainly be refused. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, type DictionaryItem, type Doc, type DocFields, type HistoryLine, type PersonPick, type UndoAction, type User } from "../api";
import { daysLeft, dmy, docNo, dueOf, holder, message, todayIso, when } from "../lib";
import { Edited } from "./doc";
import { DateField, Field, NumberField, TextField } from "./form";
import { useAction, useAutosave, useForm } from "./hooks";
import { PeoplePicker } from "./PeoplePicker";
import { useUndo } from "./Undo";
import { Icon, Left, Right, SearchBox, Urgent } from "./ui";

export const OVERSEER = (u: User) => u.role === "superchief" || u.role === "admin";
export const nameOf = (items: DictionaryItem[], id: number | null) => (id ? (items.find((i) => i.id === id)?.name ?? "—") : null);

export const Problem = ({ text }: { text: string }) =>
  text ? (
    <p className="error" role="alert">
      {text}
    </p>
  ) : null;

export function Choice({ items, kind, value, onChange, id, empty = "— не вказано —" }: { items: DictionaryItem[]; kind: string; value: number | null; onChange: (v: number | null) => void; id?: string; empty?: string }) {
  return (
    <select id={id} className="input sel" value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">{empty}</option>
      {items
        // a switched-off value is not offered, but a document that has it keeps showing it
        .filter((i) => i.kind === kind && (i.active || i.id === value))
        .map((i) => (
          <option key={i.id} value={i.id}>
            {i.name}
          </option>
        ))}
    </select>
  );
}

/** An action from the card; with ``undo`` the toast offers «Скасувати» (stage2-roles.md, rule 9). */
type Act = (call: () => Promise<Doc | void>, undo?: { text: string; action: UndoAction }) => Promise<void>;
type Part = { doc: Doc; user: User; people: PersonPick[]; items: DictionaryItem[]; busy: boolean; act: Act };

export function DocCard({
  doc,
  user,
  people,
  items,
  onChanged,
  onClose,
  onDirty,
  place,
  wide = false,
}: {
  doc: Doc;
  user: User;
  people: PersonPick[];
  items: DictionaryItem[];
  /** null: the document is gone (its registration was undone) */
  onChanged: (d: Doc | null) => void;
  onClose?: () => void;
  onDirty?: (dirty: boolean) => void;
  /** where it stands in the list, to go to the neighbours */
  place?: { at: number; of: number; go: (step: number) => void };
  /** the виконавець's desk: the card is the page's main part */
  wide?: boolean;
}) {
  const { busy, error, run, setError } = useAction();
  const { offer } = useUndo();
  // the fields still on their way are saved before any other action
  const flush = useRef<() => Promise<boolean>>(async () => true);
  const [stamp, setStamp] = useState(0); // something happened: the journal asks again
  const changed = (d: Doc | null) => {
    setStamp((n) => n + 1);
    onChanged(d);
  };
  const act: Act = async (call, undo) => {
    await run(async () => {
      if (!(await flush.current())) return; // the reason is by the fields: nothing goes on with old data
      const after = await call();
      if (after) changed(after);
      if (undo) offer({ ...undo, doc: doc.id, after: changed });
    });
  };
  useEffect(() => setError(""), [doc.id, setError]);

  const executor = doc.executor?.id === user.id;
  const helping = doc.helpers.some((p) => p.id === user.id);
  const inRozpys = doc.addressees.some((p) => p.id === user.id) && user.role === "chief";
  const leads = OVERSEER(user) || (inRozpys && (!doc.chief || doc.chief.id === user.id));
  const prepared = doc.kind === "prepared";
  const editable = (doc.state === "work" && (executor || helping)) || (prepared && (executor || OVERSEER(user)));
  const part: Part = { doc, user, people, items, busy, act };
  const left = daysLeft(dueOf(doc));
  return (
    <aside className={wide ? "doc-card wide" : "doc-card"} aria-label="Картка документа">
      {!wide && (
        <header className="doc-bar">
          {place && (
            <>
              <button type="button" className="btn2 square" disabled={place.at <= 0} onClick={() => place.go(-1)} aria-label="Попередній документ">
                <Left />
              </button>
              <button type="button" className="btn2 square" disabled={place.at >= place.of - 1} onClick={() => place.go(1)} aria-label="Наступний документ">
                <Right />
              </button>
              {place.at >= 0 && (
                <span className="muted">
                  {place.at + 1} з {place.of}
                </span>
              )}
            </>
          )}
          <span className="spacer" />
          <button type="button" className="x" onClick={onClose} aria-label="Закрити картку">
            <Icon name="x" size={16} />
          </button>
        </header>
      )}
      <div className="doc-body" key={doc.id}>
        <div className="doc-title">
          <div>
            <p className="muted">
              {prepared ? "Підготовлений" : "Вхідний"} {docNo(doc.number)} від {dmy(doc.doc_date)}
              {doc.urgent && <Urgent />}
            </p>
            <h2>{doc.summary || "Зміст ще не вписано"}</h2>
            <Edited d={doc} />
          </div>
          {wide && !prepared && doc.state !== "closed" && (
            <div className="doc-left">
              <b className={left < 0 && doc.state === "work" ? "late-text" : undefined}>{left === 0 ? "Сьогодні" : left === 1 ? "Завтра" : `${left < 0 ? "−" : ""}${Math.abs(left)} дн.`}</b>
              <span className="muted">строк {dmy(dueOf(doc))}</span>
            </div>
          )}
        </div>
        {!prepared && <Steps doc={doc} />}
        {doc.note && doc.state === "work" && (
          <p className="returned">
            <b>Повернули:</b> {doc.note}
          </p>
        )}
        {doc.state === "unassigned" && leads && <AssignPart {...part} />}
        {doc.state === "review" && leads && !executor && <ReviewPart {...part} onDirty={onDirty} />}
        {editable && <WorkPart {...part} main={executor || prepared} flush={flush} onSaved={changed} />}
        <Problem text={error} />
        <Facts {...part} editable={editable} />
        {(doc.state === "work" || doc.state === "review") && leads && <PeoplePart {...part} />}
        {doc.state === "closed" && leads && <ReopenPart {...part} onDirty={onDirty} />}
        {OVERSEER(user) && !prepared && doc.state !== "closed" && (
          <button type="button" className="btn2" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => act(() => api.markUrgent(doc.id, !doc.urgent))}>
            {doc.urgent ? "Зняти «Терміново»" : "Позначити «Терміново»"}
          </button>
        )}
        <History id={doc.id} stamp={stamp} />
      </div>
    </aside>
  );
}

/** Розпис → Виконання → Перевірка → Закрито, and who has it at each. */
function Steps({ doc }: { doc: Doc }) {
  const at = { unassigned: 0, work: 1, review: 2, closed: 3, prepared: 3 }[doc.state];
  const steps = [
    ["Розпис", doc.state === "unassigned" ? holder(doc) : (doc.chief?.name ?? "")],
    ["Виконання", doc.executor?.name ?? ""],
    ["Перевірка", doc.state === "review" ? holder(doc) : at > 2 && doc.chief?.id !== doc.executor?.id ? (doc.chief?.name ?? "") : ""],
    ["Закрито", doc.done_at && at > 2 ? dmy(doc.done_at) : ""],
  ];
  return (
    <ol className="steps" aria-label="Етап">
      {steps.map(([label, who], i) => (
        <li key={label} className={i === at ? "now" : i < at ? "past" : undefined} aria-current={i === at ? "step" : undefined}>
          <i aria-hidden="true" />
          {label}
          <small>{i <= at ? who : ""}</small>
        </li>
      ))}
    </ol>
  );
}

/** Whom to give it to: the first one picked answers for it, the rest help. */
function AssignPart({ doc, user, people, busy, act }: Part) {
  const [picked, setPicked] = useState<PersonPick[]>([]);
  const [q, setQ] = useState("");
  const [deadline, setDeadline] = useState(doc.super_deadline);
  useEffect(() => {
    setPicked([]);
    setDeadline(doc.super_deadline);
  }, [doc.id, doc.super_deadline]);
  const text = q.trim().toLowerCase();
  const free = people
    .filter((p) => p.role === "user" && !picked.includes(p) && p.name.toLowerCase().includes(text))
    .sort((a, b) => a.load - b.load || a.name.localeCompare(b.name, "uk"));
  const most = Math.max(5, ...people.map((p) => p.load));
  const today = todayIso();
  return (
    <section className="do">
      <header>
        <h3>{picked.length ? "Хто допоможе?" : "Хто виконає?"}</h3>
        {user.role === "chief" && !picked.length && (
          <button type="button" className="btn2" disabled={busy} onClick={() => act(() => api.assign(doc.id, user.id, null), { text: "Виконуєте самі", action: "document_assigned" })}>
            Виконаю сам
          </button>
        )}
      </header>
      {picked.length > 0 && <Chips people={picked} onDrop={(p) => setPicked(picked.filter((x) => x !== p))} />}
      <SearchBox value={q} onChange={setQ} placeholder="Прізвище" label="Пошук людини" width={2000} />
      <div className="load-list">
        {free.map((p) => (
          <button
            type="button"
            key={p.id}
            onClick={() => {
              setPicked([...picked, p]);
              setQ("");
            }}
          >
            <b>{p.name}</b>
            <span className="load-bar" aria-hidden="true">
              <i style={{ transform: `scaleX(${p.load / most})` }} />
            </span>
            <span className="muted num">{p.load} в роботі</span>
          </button>
        ))}
        {!free.length && <p className="muted">{text ? `За «${q}» нікого немає.` : "Більше нікого немає."}</p>}
      </div>
      {picked.length > 0 && (
        <div className="do-row">
          <DateField label="Строк відділу" value={deadline} onChange={setDeadline} min={today < doc.super_deadline ? today : undefined} max={doc.super_deadline} shortcuts={false} />
          <button
            type="button"
            className="btn1"
            disabled={busy || !deadline}
            aria-busy={busy}
            onClick={() =>
              act(
                () =>
                  api.assign(
                    doc.id,
                    picked[0].id,
                    deadline === doc.super_deadline ? null : deadline,
                    picked.slice(1).map((p) => p.id),
                  ),
                { text: `${docNo(doc.number)} → ${picked.map((p) => p.name).join(", ")}`, action: "document_assigned" },
              )
            }
          >
            Призначити
          </button>
        </div>
      )}
    </section>
  );
}

const Chips = ({ people, onDrop }: { people: PersonPick[]; onDrop: (p: PersonPick) => void }) => (
  <ul className="people-chips" aria-label="Вибрано">
    {people.map((p, i) => (
      <li key={p.id} className={i ? undefined : "main-one"}>
        {p.name} <small>{i ? "помічник" : "головний"}</small>
        <button type="button" className="clear" aria-label={`Прибрати ${p.name}`} onClick={() => onDrop(p)}>
          <Icon name="x" size={14} />
        </button>
      </li>
    ))}
  </ul>
);

type Typing = { onDirty?: (dirty: boolean) => void };

function ReviewPart({ doc, busy, act, onDirty }: Part & Typing) {
  const [open, setOpen] = useState(false);
  return (
    <section className="do">
      <h3>{doc.executor?.name} виконав. Перевірте</h3>
      <div className="do-buttons">
        <button type="button" className="btn1" disabled={busy} onClick={() => act(() => api.approve(doc.id), { text: `${docNo(doc.number)} закрито`, action: "document_approved" })}>
          Закрити документ
        </button>
        <button type="button" className="btn2" aria-expanded={open} onClick={() => setOpen(!open)}>
          Повернути
        </button>
      </div>
      {open && (
        <Why label="Що виправити" missing="Напишіть, що виправити" button="Повернути виконавцю" busy={busy} onDirty={onDirty} onSend={(text) => act(() => api.sendBack(doc.id, text), { text: "Повернуто на доопрацювання", action: "document_returned" })} />
      )}
    </section>
  );
}

function ReopenPart({ doc, busy, act, onDirty }: Part & Typing) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" className="btn2" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}>
        Відкрити знову
      </button>
    );
  return (
    <section className="do">
      <Why label="Чому відкриваєте" missing="Напишіть, чому відкриваєте" button="Відкрити знову" busy={busy} onDirty={onDirty} onSend={(text) => act(() => api.reopen(doc.id, text))} />
    </section>
  );
}

/** A reason one cannot go on without. */
function Why({ label, missing, button, busy, onSend, onDirty }: { label: string; missing: string; button: string; busy: boolean; onSend: (text: string) => void } & Typing) {
  const [text, setText] = useState("");
  const [tried, setTried] = useState(false);
  const dirty = text.trim() !== "";
  useEffect(() => {
    onDirty?.(dirty);
    return () => onDirty?.(false);
  }, [dirty, onDirty]);
  return (
    <form
      className="why-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) onSend(text);
        else setTried(true);
      }}
    >
      <Field label={label} htmlFor="why" required error={tried && !dirty ? missing : ""}>
        <TextField id="why" value={text} onChange={setText} autoFocus />
      </Field>
      <button className="btn2" disabled={busy}>
        {button}
      </button>
    </form>
  );
}

/** Помічники and another виконавець, for whoever leads the document. */
function PeoplePart({ doc, user, people, busy, act }: Part) {
  const [open, setOpen] = useState(false);
  const [executor, setExecutor] = useState<PersonPick[]>([]);
  const of = (ids: number[]) => ids.flatMap((id) => people.find((p) => p.id === id) ?? []);
  const now = doc.helpers.map((p) => p.id);
  const [helpers, setHelpers] = useState<PersonPick[]>(of(now));
  const key = now.join();
  useEffect(() => {
    setHelpers(of(key ? key.split(",").map(Number) : []));
    setExecutor([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id, doc.executor?.id, key]);
  if (!open)
    return (
      <button type="button" className="btn2" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}>
        Змінити людей
      </button>
    );
  const others = people.filter((p) => p.id !== doc.executor?.id);
  const allowed = others.filter((p) => p.role === "user" || (OVERSEER(user) && p.role === "chief" && doc.addressees.some((a) => a.id === p.id)));
  const same = helpers.map((p) => p.id).sort().join() === [...now].sort().join();
  return (
    <section className="do">
      {doc.state === "work" && (
        <div className="do-row">
          <Field label="Помічники" htmlFor="helpers">
            <PeoplePicker id="helpers" label="Помічники" people={others.filter((p) => p.role === "user")} chosen={helpers} onChange={setHelpers} />
          </Field>
          <button type="button" className="btn2" disabled={busy || same} onClick={() => act(() => api.setHelpers(doc.id, helpers.map((p) => p.id)))}>
            Зберегти
          </button>
        </div>
      )}
      <div className="do-row">
        <Field label="Інший головний виконавець" htmlFor="other">
          <PeoplePicker id="other" label="Інший головний виконавець" people={allowed} chosen={executor} onChange={setExecutor} single />
        </Field>
        <button type="button" className="btn2" disabled={busy || !executor.length} onClick={() => act(() => api.reassign(doc.id, executor[0].id, null))}>
          Змінити
        </button>
      </div>
    </section>
  );
}

const workValues = (doc: Doc) => ({
  summary: doc.summary,
  classification_id: doc.classification_id,
  copy_number: doc.copy_number,
  sheets: doc.sheets ? String(doc.sheets) : "",
  result_id: doc.result_id,
  prepared_id: doc.prepared_id,
  doc_date: doc.doc_date,
  chief_id: doc.chief?.id ?? 0,
});
type Work = ReturnType<typeof workValues>;
const sent = (v: Work) => ({ ...v, sheets: v.sheets.trim() ? Number(v.sheets) : null });
const LABELS: Record<string, string> = { summary: "стислий зміст" };

/** The fields of the виконавець and his помічники, or of the підготовлений's author. No «Зберегти»:
 *  a field is saved when one leaves it, and only that field goes (redesign.md, rule 4). */
function WorkPart({ doc, user, people, items, busy, act, main, flush, onSaved }: Part & { main: boolean; flush: { current: () => Promise<boolean> }; onSaved: (d: Doc) => void }) {
  const prepared = doc.kind === "prepared";
  const form = useForm<Work>(workValues(doc));
  const v = form.values;
  const { say } = useUndo();
  const [tried, setTried] = useState(false);
  const id = doc.id;
  const save = useCallback(
    async (next: Work, onServer: Work) => {
      const all = sent(next);
      const changed = Object.fromEntries(Object.entries(all).filter(([k, x]) => x !== sent(onServer)[k as keyof Work]));
      try {
        if (prepared) await api.editPrepared(id, { doc_date: all.doc_date, chief_id: all.chief_id, summary: all.summary, classification_id: all.classification_id, copy_number: all.copy_number, sheets: all.sheets });
        else await api.fill(id, changed as Partial<DocFields>);
      } catch (e) {
        say(`${docNo(doc.number)}: не збережено. ${message(e)}`); // seen even if the card is closed by now
        throw e;
      }
    },
    [id, doc.number, prepared, say],
  );
  const auto = useAutosave(v, save);
  // the document came again (an action, a colleague's change): what one is typing here stays
  const last = useRef(workValues(doc));
  const { merge } = form;
  const { reset } = auto;
  useEffect(() => {
    const fresh = workValues(doc);
    const before = last.current;
    last.current = fresh;
    merge(before, fresh);
    reset(fresh);
  }, [doc, merge, reset]);

  const finished = useCallback(
    async (ok: Promise<boolean>) => {
      if (await ok) api.document(id).then(onSaved, () => undefined);
      return ok;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id],
  );
  const leave = () => auto.unsaved && void finished(auto.commit());
  flush.current = () => auto.commit();
  const pick = <K extends keyof Work>(key: K, value: Work[K]) => {
    form.set(key, value);
    void finished(auto.commit({ ...v, [key]: value })); // a list or a date is left the moment it is picked
  };
  const results = items.filter((i) => i.kind === "result" && (i.active || i.id === v.result_id));
  const linking = !prepared && (v.prepared_id !== null || results.find((r) => r.id === v.result_id)?.name === "Створено документ");
  return (
    <div className="work-form">
      <Block n={1} title="Документ">
        <Field label="Стислий зміст" htmlFor="w-sum" required={!prepared} error={tried && !v.summary.trim() ? `Впишіть ${LABELS.summary}` : ""}>
          <TextField id="w-sum" value={v.summary} onChange={(x) => form.set("summary", x)} onBlur={leave} placeholder="Про що документ" clearLabel="Очистити стислий зміст" />
        </Field>
        <div className="fields three">
          <Field label="Гриф" htmlFor="w-grif">
            <Choice id="w-grif" items={items} kind="classification" value={v.classification_id} onChange={(x) => pick("classification_id", x)} />
          </Field>
          <Field label="№ примірника" htmlFor="w-copy">
            <TextField id="w-copy" value={v.copy_number} onChange={(x) => form.set("copy_number", x)} onBlur={leave} placeholder="1" clearLabel="Очистити № примірника" />
          </Field>
          <Field label="Аркушів" htmlFor="w-sheets">
            <NumberField id="w-sheets" value={v.sheets} onChange={(x) => form.set("sheets", x)} onBlur={leave} placeholder="3" />
          </Field>
        </div>
        {prepared && (
          <div className="fields">
            <DateField label="Дата" value={v.doc_date} onChange={(x) => x && x !== v.doc_date && pick("doc_date", x)} />
            {user.role !== "chief" && (
              <Field label="Начальник" htmlFor="w-chief">
                <select id="w-chief" className="input sel" value={v.chief_id} onChange={(e) => pick("chief_id", Number(e.target.value))}>
                  {people
                    .filter((p) => p.role === "chief")
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </Field>
            )}
          </div>
        )}
      </Block>
      {!prepared && (
        <Block n={2} title="Результат">
          <div className="results" role="radiogroup" aria-label="Чим завершено">
            {results.map((r) => (
              <button key={r.id} type="button" role="radio" aria-checked={v.result_id === r.id} className="btn2" onClick={() => pick("result_id", v.result_id === r.id ? null : r.id)}>
                {r.name}
              </button>
            ))}
          </div>
          {linking && <LinkPart doc={doc} people={people} value={v.prepared_id} busy={busy} act={act} onPick={(x) => pick("prepared_id", x)} />}
        </Block>
      )}
      {main && (
        <Block n={prepared ? 2 : 3} title="Справа">
          <CasePart doc={doc} busy={busy} act={act} />
        </Block>
      )}
      <footer className="work-foot">
        <span className="muted" role="status">
          {auto.error ? "" : auto.unsaved ? "Ще не збережено" : "✓ Усе збережено"}
        </span>
        <Problem text={auto.error} />
        <span className="spacer" />
        {!prepared &&
          (main ? (
            <button
              type="button"
              className="btn1"
              disabled={busy}
              aria-busy={busy}
              onClick={() => (v.summary.trim() ? act(() => api.complete(doc.id), { text: `${docNo(doc.number)}: виконано`, action: "document_completed" }) : setTried(true))}
            >
              Виконано
            </button>
          ) : (
            <span>Завершує головний виконавець, {doc.executor?.name}</span>
          ))}
      </footer>
    </div>
  );
}

const Block = ({ n, title, children }: { n: number; title: string; children: ReactNode }) => (
  <section className="block">
    <h3>
      <span>{n}</span> {title}
    </h3>
    <div>{children}</div>
  </section>
);

/** «Створено документ»: which one — from one's own, or a new one here. */
function LinkPart({ doc, people, value, busy, act, onPick }: { doc: Doc; people: PersonPick[]; value: number | null; busy: boolean; act: Act; onPick: (id: number | null) => void }) {
  const [mine, setMine] = useState<Doc[]>([]);
  const [number, setNumber] = useState("");
  const executor = doc.executor?.id;
  useEffect(() => {
    // shortcut: his last 100 підготовлених to choose from; a search when somebody has more
    api.documents({ kind: "prepared", who: executor, sort: "date", desc: true }, 0, 100).then(
      (p) => setMine(p.rows),
      () => setMine([]),
    );
  }, [executor, value]);
  const create = async () => {
    const chief = doc.chief?.id ?? people.find((p) => p.role === "chief")?.id ?? 0;
    const made = await api.createPrepared({ number, doc_date: todayIso(), chief_id: chief });
    setNumber("");
    return api.fill(doc.id, { prepared_id: made.id });
  };
  return (
    <div className="fields link-part">
      <Field label="Підготовлений документ" htmlFor="w-link">
        <select id="w-link" className="input sel" value={value ?? ""} onChange={(e) => onPick(e.target.value ? Number(e.target.value) : null)}>
          <option value="">— оберіть —</option>
          {mine.map((p) => (
            <option key={p.id} value={p.id}>
              {docNo(p.number)} від {dmy(p.doc_date)}
              {p.summary && `, ${p.summary}`}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Або новий" htmlFor="w-new">
        <span className="prefixed">
          <span>№ 13/</span>
          <input id="w-new" className="input" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="412" />
          <button type="button" className="btn2" disabled={busy || !number.trim()} onClick={() => act(create)}>
            Створити
          </button>
        </span>
      </Field>
    </div>
  );
}

/** Into a справа from the list, or a new one (whoever starts it answers for it). */
function CasePart({ doc, busy, act }: { doc: Doc; busy: boolean; act: Act }) {
  const [choices, setChoices] = useState<{ id: number; number: string; title: string }[]>([]);
  const [fresh, setFresh] = useState(false);
  const [number, setNumber] = useState("");
  const [title, setTitle] = useState("");
  const now = doc.filing?.case_id;
  useEffect(() => {
    api.caseChoices().then(setChoices, () => setChoices([]));
    setFresh(false);
    setNumber("");
    setTitle("");
  }, [doc.id, now]);
  const file = (body: Parameters<typeof api.fileDocument>[1]) => act(() => api.fileDocument(doc.id, body), { text: "Долучено до справи", action: "document_filed" });
  return (
    <>
      <Field label="Долучити до справи" htmlFor="c-pick">
        <select id="c-pick" className="input sel" disabled={busy} value={fresh ? "new" : (now ?? "")} onChange={(e) => (e.target.value === "new" ? setFresh(true) : e.target.value && file({ case_id: Number(e.target.value) }))}>
          {!now && <option value="">Обрати пізніше</option>}
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.number} {c.title}
            </option>
          ))}
          <option value="new">+ Нова справа…</option>
        </select>
      </Field>
      {fresh && (
        <form
          className="new-case"
          onSubmit={(e) => {
            e.preventDefault();
            if (number.trim()) file({ number, title });
          }}
        >
          <TextField value={number} onChange={setNumber} placeholder="№ справи" aria-label="№ нової справи" autoFocus />
          <TextField value={title} onChange={setTitle} placeholder="Назва" aria-label="Назва нової справи" />
          <button className="btn2" disabled={busy || !number.trim()}>
            Долучити
          </button>
        </form>
      )}
    </>
  );
}

function Facts({ doc, items, editable }: Part & { editable: boolean }) {
  const facts: [string, ReactNode][] =
    doc.kind === "prepared"
      ? [
          ["Автор", doc.executor?.name],
          ["Начальник", doc.chief?.name],
        ]
      : [
          ["Головний виконавець", doc.executor?.name],
          ["Помічники", doc.helpers.map((p) => p.name).join(", ")],
          ["Строк", dmy(dueOf(doc)) + (doc.dept_deadline ? ` (загальний ${dmy(doc.super_deadline)})` : "")],
          ["Зараз у", holder(doc)],
          ["Резолюція", nameOf(items, doc.resolution_id)],
          ["Розписано", doc.addressees.map((p) => p.name).join(", ")],
        ];
  if (!editable) {
    facts.push(["Гриф", nameOf(items, doc.classification_id)], ["Примірник / аркушів", `${doc.copy_number || "—"} / ${doc.sheets ?? "—"}`]);
    if (doc.kind === "incoming") facts.push(["Результат", nameOf(items, doc.result_id)]);
  }
  const f = doc.filing;
  facts.push(["Справа", f ? `${f.case_number}${f.volume ? `, том ${f.volume}, арк. ${f.sheets || "—"}` : ""}` : null]);
  return (
    <dl className="facts">
      {facts.map(([k, value]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{value || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function History({ id, stamp }: { id: number; stamp: number }) {
  const [lines, setLines] = useState<HistoryLine[]>([]);
  useEffect(() => {
    let live = true;
    api.history(id).then(
      (l) => live && setLines(l),
      () => undefined, // the card works without it
    );
    return () => {
      live = false;
    };
  }, [id, stamp]);
  if (!lines.length) return null;
  return (
    <section className="history">
      <h3>Журнал</h3>
      <ul>
        {lines.map((l, i) => (
          <li key={i}>
            <time dateTime={l.at}>{when(l.at)}</time>
            <span>
              {l.name}: {l.label.toLowerCase()}
              {/* the details begin with the document's own № */}
              <small>{l.details.replace(/^№ \S+?(: |$)/, "")}</small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

