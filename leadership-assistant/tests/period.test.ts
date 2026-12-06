/** The chat period (D58): school years from 2022/23, Monday-to-Sunday weeks, validation and labels. */
import { describe, expect, it } from "vitest";
import { checkPeriod, defaultPeriod, describePeriod, periodContext, periodLabel, samePeriod, schoolYearOf, schoolYears, weekOf, weeksOf } from "@/lib/ai/period";

const TODAY = "2026-12-06"; // a Sunday

describe("period", () => {
  it("school years run 1 September to 31 August and start at 2022/23", () => {
    expect(schoolYearOf("2026-12-06")).toBe(2026);
    expect(schoolYearOf("2027-05-01")).toBe(2026);
    expect(schoolYearOf("2026-09-01")).toBe(2026);
    expect(schoolYearOf("2026-08-31")).toBe(2025);
    const years = schoolYears(TODAY);
    expect(years.map((y) => y.label)).toEqual(["2026/27", "2025/26", "2024/25", "2023/24", "2022/23"]);
    expect(years[0]).toMatchObject({ current: true, period: { kind: "year", from: "2026-09-01", to: "2027-08-31" } });
    expect(years.at(-1)!.period).toEqual({ kind: "year", from: "2022-09-01", to: "2023-08-31" });
    expect(defaultPeriod(TODAY)).toEqual(years[0].period);
  });

  it("weeks run Monday to Sunday", () => {
    expect(weekOf("2026-12-06")).toEqual({ kind: "week", from: "2026-11-30", to: "2026-12-06" });
    expect(weekOf("2026-11-30")).toEqual({ kind: "week", from: "2026-11-30", to: "2026-12-06" });
    const weeks = weeksOf(2026, TODAY);
    expect(weeks[0]).toEqual(weekOf(TODAY));
    expect(weeks.at(-1)).toEqual({ kind: "week", from: "2026-08-31", to: "2026-09-06" }); // the week holding 1 September
    expect(weeks).toHaveLength(14);
    expect(weeksOf(2025, TODAY)).toHaveLength(53); // a whole past year
    expect(weeksOf(2027, TODAY)).toEqual([]); // not started
  });

  it("checks what the browser sends", () => {
    expect(checkPeriod({ kind: "year", from: "2024-09-01", to: "2025-08-31" }, TODAY)).toBeNull();
    expect(checkPeriod({ kind: "week", from: "2026-11-30", to: "2026-12-06" }, TODAY)).toBeNull();
    expect(checkPeriod({ kind: "range", from: "2026-10-01", to: "2026-10-15" }, TODAY)).toBeNull();
    expect(checkPeriod({ kind: "range", from: "2026-10-15", to: "2026-10-01" }, TODAY)).toMatch(/starts after/);
    expect(checkPeriod({ kind: "range", from: "2022-06-01", to: "2022-10-01" }, TODAY)).toMatch(/2022/);
    expect(checkPeriod({ kind: "range", from: "2027-09-01", to: "2027-09-02" }, TODAY)).toMatch(/current school year/);
    expect(checkPeriod({ kind: "week", from: "2026-12-01", to: "2026-12-07" }, TODAY)).toMatch(/Monday/);
    expect(checkPeriod({ kind: "year", from: "2024-09-01", to: "2025-06-30" }, TODAY)).toMatch(/1 September/);
    expect(checkPeriod({ kind: "range", from: "2026-02-30", to: "2026-03-01" }, TODAY)).toMatch(/yyyy-mm-dd/);
  });

  it("labels and describes periods for the picker and the model", () => {
    expect(periodLabel(defaultPeriod(TODAY), TODAY)).toBe("This school year");
    expect(periodLabel({ kind: "year", from: "2024-09-01", to: "2025-08-31" }, TODAY)).toBe("School year 2024/25");
    expect(periodLabel(weekOf(TODAY), TODAY)).toBe("This week");
    expect(periodLabel({ kind: "week", from: "2026-11-23", to: "2026-11-29" }, TODAY)).toBe("Last week");
    expect(periodLabel({ kind: "week", from: "2025-09-08", to: "2025-09-14" }, TODAY)).toBe("Week of 8 Sept 2025");
    expect(periodLabel({ kind: "range", from: "2026-10-01", to: "2026-11-15" }, TODAY)).toBe("1 Oct to 15 Nov 2026");
    expect(describePeriod({ kind: "year", from: "2025-09-01", to: "2026-08-31" }, TODAY)).toBe("school year 2025/26, 1 Sept 2025 to 31 Aug 2026");
    expect(periodContext(defaultPeriod(TODAY), TODAY)).toMatch(/^Selected period: this school year 2026\/27, 1 Sept 2026 to 31 Aug 2027 \(2026-09-01 to 2027-08-31, so far to today\)\. Use these dates/);
    expect(periodContext({ kind: "week", from: "2025-09-08", to: "2025-09-14" }, TODAY)).toMatch(/^Selected period: the week of 8 Sept to 14 Sept 2025 \(2025-09-08 to 2025-09-14\)\./);
    expect(samePeriod(weekOf(TODAY), weekOf("2026-12-01"))).toBe(true);
    expect(samePeriod(weekOf(TODAY), null)).toBe(false);
  });
});
