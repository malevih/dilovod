/* Fool-proof form parts, written once (stage1-shell.md, rules 11–12): fields with ✕, digits-only
   numbers, dates as дд.мм.рррр with a calendar. The hooks behind them are in hooks.ts. */
import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { addDays, dmy, maskDmy, parseDmy, todayIso } from "../lib";
import { MonthGrid } from "./MonthGrid";
import { ClearButton, Icon } from "./ui";

/** The red star of a field one cannot go on without. */
export const Star = () => (
  <span className="req" aria-hidden="true">
    {" *"}
  </span>
);

export function Field({ label, error, hint, wide, children, htmlFor, required }: { label: string; error?: string; hint?: ReactNode; wide?: boolean; children: ReactNode; htmlFor?: string; required?: boolean }) {
  return (
    <div className={error ? "field bad" : "field"} style={wide ? { gridColumn: "1 / -1" } : undefined}>
      <label htmlFor={htmlFor}>
        {label}
        {required && <Star />}
      </label>
      {children}
      {error ? (
        <span className="field-error" role="alert">
          {error}
        </span>
      ) : (
        hint && <span className="field-hint">{hint}</span>
      )}
    </div>
  );
}

type Plain = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">;

/** A text box with the thin ✕ once there is text. */
export function TextField({ value, onChange, clearLabel = "Очистити", ...rest }: Plain & { value: string; onChange: (v: string) => void; clearLabel?: string }) {
  const box = useRef<HTMLInputElement>(null);
  return (
    <span className="input-wrap">
      <input ref={box} className="input" value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
      {value && !rest.disabled && (
        <ClearButton
          label={clearLabel}
          onClick={() => {
            onChange("");
            box.current?.focus();
          }}
        />
      )}
    </span>
  );
}

/** Digits only — typed or pasted («12а» → «12»). */
export function NumberField({ value, onChange, ...rest }: Plain & { value: string; onChange: (v: string) => void }) {
  return (
    <span className="input-wrap">
      <input className="input num" inputMode="numeric" value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))} {...rest} />
      {value && !rest.disabled && <ClearButton label="Очистити" onClick={() => onChange("")} />}
    </span>
  );
}

/** дд.мм.рррр with a calendar under the button. ``onChange`` gets an ISO day once the text is a
 *  real day within min..max, and "" otherwise; what is wrong is said when the box is left. */
export function DateField({
  value,
  onChange,
  min,
  max,
  id,
  label,
  autoFocus,
  shortcuts = true,
  required,
  missing = "",
  days,
}: {
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  id?: string;
  label: string;
  autoFocus?: boolean;
  shortcuts?: boolean;
  required?: boolean;
  /** said under the box when the form was sent without it */
  missing?: string;
  /** buttons beside the box: that many days from today */
  days?: number[];
}) {
  const own = useId();
  const boxId = id ?? own;
  const [text, setText] = useState(dmy(value || null).replace("—", ""));
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  // a new value from outside (the calendar, a reset) replaces the text; our own typing does not
  useEffect(() => {
    const parsed = parseDmy(text);
    const mine = parsed && parsed !== "bad" ? parsed : "";
    if (value !== mine) setText(value ? dmy(value) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const problem = (t: string): string => {
    if (!t) return "";
    const iso = parseDmy(t);
    if (iso === null) return "Дата у форматі дд.мм.рррр";
    if (iso === "bad") return "Такої дати немає";
    if (min && iso < min) return `Не раніше ${dmy(min)}`;
    if (max && iso > max) return `Не пізніше ${dmy(max)}`;
    return "";
  };
  const type = (raw: string) => {
    const t = maskDmy(raw);
    setText(t);
    const iso = parseDmy(t);
    const ok = iso && iso !== "bad" && !problem(t) ? iso : "";
    if (ok !== value) onChange(ok);
    if (error && !problem(t)) setError("");
  };
  const pick = (iso: string) => {
    setText(dmy(iso));
    setError("");
    onChange(iso);
    setOpen(false);
    input.current?.focus();
  };
  const base = min && min > todayIso() ? min : todayIso();

  return (
    <div
      className={error || missing ? "field bad" : "field"}
      ref={wrap}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation(); // closes the calendar, not the dialog around it
          setOpen(false);
          input.current?.focus();
        }
      }}
    >
      <label htmlFor={boxId}>
        {label}
        {required && <Star />}
      </label>
      <div className={days ? "date-row with-days" : "date-row"}>
      <span className="input-wrap date">
        <input
          ref={input}
          id={boxId}
          className="input num"
          inputMode="numeric"
          placeholder="дд.мм.рррр"
          autoComplete="off"
          autoFocus={autoFocus}
          value={text}
          aria-invalid={!!error}
          onChange={(e) => type(e.target.value)}
          onBlur={() => setError(problem(text))}
          onKeyDown={(e) => e.key === "ArrowDown" && e.altKey && setOpen(true)}
        />
        <button type="button" className="clear cal" aria-label={`Календар: ${label}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <Icon name="calendar" size={16} />
        </button>
      </span>
      {days?.map((n) => {
        const iso = addDays(todayIso(), n);
        return (
          <button key={n} type="button" className="btn2 day" aria-pressed={value === iso} aria-label={n ? `Через ${n} дн.` : "Сьогодні"} disabled={(!!min && iso < min) || (!!max && iso > max)} onClick={() => pick(iso)}>
            {n ? `+${n}` : "Сьогодні"}
          </button>
        );
      })}
      </div>
      {(error || missing) && (
        <span className="field-error" role="alert">
          {error || missing}
        </span>
      )}
      {open && (
        <div
          className="calendar pop-down"
          role="dialog"
          aria-label={label}
        >
          <MonthGrid selected={value || undefined} onSelect={pick} min={min} max={max} />
          {shortcuts && (
            <div className="calendar-quick">
              {[
                ["Сьогодні", todayIso()],
                ["+10 днів", addDays(base, 10)],
                ["+30 днів", addDays(base, 30)],
              ].map(([l, iso]) => (
                <button key={l} type="button" disabled={(!!min && iso < min) || (!!max && iso > max)} onClick={() => pick(iso)}>
                  {l}
                  <span>{dmy(iso).slice(0, 5)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
