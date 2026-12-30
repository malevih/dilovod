/* One month grid for the date picker and the «Календар» page (strategy.md): react-day-picker
   without its stylesheet — the look is ours (index.css, «calendar»), the work is the library's:
   keyboard, Ukrainian names, weeks from Monday, the month sliding in. */
import { useEffect, useMemo, useRef } from "react";
import { DayPicker, type DayButtonProps, type Matcher } from "@daypicker/react";
import { uk } from "@daypicker/react/locale/uk";
import { dateOf, isoOf } from "../lib";

export function MonthGrid({
  selected,
  onSelect,
  month,
  onMonthChange,
  min,
  max,
  marks,
  counts,
}: {
  selected?: string;
  onSelect?: (iso: string) => void;
  month?: string;
  onMonthChange?: (iso: string) => void;
  min?: string;
  max?: string;
  /** days to mark by class: { late: ["2027-01-10"] } → .rdp-day.mark-late */
  marks?: Record<string, string[]>;
  /** a number under the day: how many documents are due that day («Календар») */
  counts?: Record<string, number>;
}) {
  const disabled: Matcher[] = [];
  if (min) disabled.push({ before: dateOf(min) });
  if (max) disabled.push({ after: dateOf(max) });
  const components = useMemo(() => (counts ? { DayButton: counted(counts) } : undefined), [counts]);
  const modifiers = Object.fromEntries(Object.entries(marks ?? {}).map(([k, days]) => [k, days.map(dateOf)]));
  return (
    <DayPicker
      mode="single"
      locale={uk}
      weekStartsOn={1}
      animate
      showOutsideDays
      selected={selected ? dateOf(selected) : undefined}
      onSelect={(d) => d && onSelect?.(isoOf(d))}
      defaultMonth={selected ? dateOf(selected) : undefined}
      month={month ? dateOf(month) : undefined}
      onMonthChange={onMonthChange && ((d) => onMonthChange(isoOf(d)))}
      disabled={disabled}
      modifiers={modifiers}
      modifiersClassNames={Object.fromEntries(Object.keys(modifiers).map((k) => [k, `mark-${k}`]))}
      components={components}
    />
  );
}

/** The library's day button with the count under the date; it keeps the keyboard focus moving. */
const counted = (counts: Record<string, number>) =>
  function DayButton({ day, modifiers, children, ...rest }: DayButtonProps) {
    const ref = useRef<HTMLButtonElement>(null);
    useEffect(() => {
      if (modifiers.focused) ref.current?.focus();
    }, [modifiers.focused]);
    const n = counts[isoOf(day.date)];
    return (
      <button ref={ref} {...rest}>
        {children}
        {n ? <span className="day-n">{n}</span> : null}
      </button>
    );
  };
