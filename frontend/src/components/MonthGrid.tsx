/* The month of the date picker (strategy.md): react-day-picker
   without its stylesheet — the look is ours (index.css, «calendar»), the work is the library's:
   keyboard, Ukrainian names, weeks from Monday, the month sliding in. */
import { DayPicker, type Matcher } from "@daypicker/react";
import { uk } from "@daypicker/react/locale/uk";
import { dateOf, isoOf } from "../lib";

export function MonthGrid({
  selected,
  onSelect,
  min,
  max,
}: {
  selected?: string;
  onSelect?: (iso: string) => void;
  min?: string;
  max?: string;
}) {
  const disabled: Matcher[] = [];
  if (min) disabled.push({ before: dateOf(min) });
  if (max) disabled.push({ after: dateOf(max) });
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
      disabled={disabled}
    />
  );
}
