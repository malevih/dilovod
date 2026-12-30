/* docs/contracts/stages4-7.md, rules 7 and 9: the calendar's day colours, the statistics periods. */
import { describe, expect, it } from "vitest";
import type { Doc } from "../api";
import { addDays, dayMarks, periodOf, todayIso } from "../lib";

const doc = (over: Partial<Doc>): Doc => ({ state: "work", super_deadline: todayIso(), dept_deadline: null, urgent: false, ...over }) as Doc;

describe("day colours (rule 7)", () => {
  it("red only for overdue, yellow for no executor, dot for urgent; review is not overdue", () => {
    const past = addDays(todayIso(), -2);
    const marks = dayMarks([
      doc({ super_deadline: past }),
      doc({ super_deadline: addDays(todayIso(), -3), state: "review" }),
      doc({ state: "unassigned", super_deadline: addDays(todayIso(), 5), dept_deadline: null }),
      doc({ urgent: true, super_deadline: addDays(todayIso(), 9), dept_deadline: addDays(todayIso(), 4) }),
    ]);
    expect(marks.late).toEqual([past]);
    expect(marks.wait).toEqual([addDays(todayIso(), 5)]);
    expect(marks.urgent).toEqual([addDays(todayIso(), 4)]); // the відділ's deadline counts
  });
});

describe("periods (rule 9)", () => {
  it("week from Monday, month, quarter, year", () => {
    expect(periodOf("week", "2026-12-30")).toEqual(["2026-12-28", "2027-01-03"]);
    expect(periodOf("month", "2026-02-10")).toEqual(["2026-02-01", "2026-02-28"]);
    expect(periodOf("quarter", "2026-11-05")).toEqual(["2026-10-01", "2026-12-31"]);
    expect(periodOf("year", "2026-06-01")).toEqual(["2026-01-01", "2026-12-31"]);
  });
});
