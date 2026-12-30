/* One month grid for the date picker and the «Календар» page (strategy.md): react-day-picker
   without its stylesheet — the look is ours (index.css, «calendar»), the work is the library's:
   keyboard, Ukrainian names, weeks from Monday, the month sliding in. */
import { DayPicker, type Matcher } from "@daypicker/react";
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
}: {
  selected?: string;
  onSelect?: (iso: string) => void;
  month?: string;
  onMonthChange?: (iso: string) => void;
  min?: string;
  max?: string;
  /** days to mark by class: { late: ["2027-01-10"] } → .rdp-day.mark-late */
  marks?: Record<string, string[]>;
}) {
  const disabled: Matcher[] = [];
  if (min) disabled.push({ before: dateOf(min) });
  if (max) disabled.push({ after: dateOf(max) });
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
    />
  );
}
