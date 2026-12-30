/* docs/contracts/stages4-7.md, rule 9: the statistics periods. */
import { describe, expect, it } from "vitest";
import { periodOf } from "../lib";

describe("periods (rule 9)", () => {
  it("week from Monday, month, quarter, year", () => {
    expect(periodOf("week", "2026-12-30")).toEqual(["2026-12-28", "2027-01-03"]);
    expect(periodOf("month", "2026-02-10")).toEqual(["2026-02-01", "2026-02-28"]);
    expect(periodOf("quarter", "2026-11-05")).toEqual(["2026-10-01", "2026-12-31"]);
    expect(periodOf("year", "2026-06-01")).toEqual(["2026-01-01", "2026-12-31"]);
  });
});
