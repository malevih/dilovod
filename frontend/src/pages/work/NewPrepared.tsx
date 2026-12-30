/* «Новий підготовлений» (docs/contracts/prepared-and-cases.md, rules 8–11). */
import { useState } from "react";
import { api, type DictionaryItem, type Doc, type PersonPick, type User } from "../../api";
import { Choice, Problem } from "../../components/DocCard";
import { DateField, Field, NumberField, TextField } from "../../components/form";
import { useAction, useForm } from "../../components/hooks";
import { useUndo } from "../../components/Undo";
import { Modal } from "../../components/ui";
import { docNo, todayIso } from "../../lib";

export function NewPrepared({ user, people, items, onClose, onMade }: { user: User; people: PersonPick[]; items: DictionaryItem[]; onClose: () => void; onMade: (d: Doc) => void }) {
  const chiefs = people.filter((p) => p.role === "chief");
  const form = useForm({ number: "", date: todayIso(), summary: "", grif: null as number | null, sheets: "", chief: user.role === "chief" ? user.id : (chiefs[0]?.id ?? 0) });
  const v = form.values;
  const { busy, error, run } = useAction();
  const { say } = useUndo();
  const [tried, setTried] = useState(false);
  const save = () => {
    if (!v.number.trim() || !v.date || !v.summary.trim()) {
      setTried(true);
      return;
    }
    void run(async () => {
      const made = await api.createPrepared({ number: v.number, doc_date: v.date, chief_id: v.chief, classification_id: v.grif, summary: v.summary, sheets: v.sheets ? Number(v.sheets) : null });
      say(`Створено ${docNo(made.number)}`);
      onMade(made);
    });
  };
  return (
    <Modal
      title="Новий підготовлений"
      width={640}
      onClose={onClose}
      dirty={form.dirty}
      onSave={save}
      footer={
        <>
          <span className="spacer" />
          <button type="submit" form="add-form" className="btn1" disabled={busy} aria-busy={busy}>
            Створити
          </button>
        </>
      }
    >
      <form
        id="add-form"
        noValidate
        className="modal-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="fields">
          <Field label="Номер з журналу РСВ" htmlFor="p-no" required error={tried && !v.number.trim() ? "Впишіть номер" : ""}>
            <span className="prefixed">
              <span>№ 13/</span>
              <TextField id="p-no" value={v.number} onChange={(x) => form.set("number", x)} placeholder="412" autoFocus clearLabel="Очистити номер" />
            </span>
          </Field>
          <DateField label="Дата" required value={v.date} onChange={(x) => form.set("date", x)} missing={tried && !v.date ? "Вкажіть дату" : ""} />
        </div>
        <Field label="Стислий зміст" htmlFor="p-sum" required error={tried && !v.summary.trim() ? "Впишіть стислий зміст" : ""}>
          <TextField id="p-sum" value={v.summary} onChange={(x) => form.set("summary", x)} placeholder="Відповідь на запит щодо постачання" clearLabel="Очистити стислий зміст" />
        </Field>
        <div className="fields">
          <Field label="Гриф" htmlFor="p-grif">
            <Choice id="p-grif" items={items} kind="classification" value={v.grif} onChange={(x) => form.set("grif", x)} />
          </Field>
          <Field label="Аркушів" htmlFor="p-sheets">
            <NumberField id="p-sheets" value={v.sheets} onChange={(x) => form.set("sheets", x)} placeholder="3" />
          </Field>
        </div>
        {user.role !== "chief" && (
          <Field label="Мій начальник" htmlFor="p-chief">
            <select id="p-chief" className="input sel" value={v.chief} onChange={(e) => form.set("chief", Number(e.target.value))}>
              {chiefs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <button type="submit" hidden />
      </form>
      <Problem text={error} />
    </Modal>
  );
}
