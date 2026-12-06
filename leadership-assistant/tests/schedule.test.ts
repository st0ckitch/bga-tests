import { describe, expect, it } from "vitest";
import { findEntity } from "@/lib/bromcom/entities";
import { sinceDate } from "@/lib/bromcom/entities/filters";
import { allJobs, dueJobs, historyJobName, historyJobs, historyJobYear, inSchoolHours, JOBS, tbilisiInstant } from "@/lib/bromcom/schedule";
import { planEntityRead } from "@/lib/bromcom/sync";

// Tbilisi is UTC+4. 2026-12-02 is a Wednesday.
const at = (iso: string) => new Date(iso);
const names = (now: Date, last: Record<string, Date | undefined> = {}) => dueJobs(now, last).map((j) => j.name);

describe("schedule", () => {
  it("school hours are Mon-Fri 08:00-17:00 Tbilisi", () => {
    expect(inSchoolHours(at("2026-12-02T04:00:00Z"))).toBe(true); // Wed 08:00
    expect(inSchoolHours(at("2026-12-02T03:59:00Z"))).toBe(false); // Wed 07:59
    expect(inSchoolHours(at("2026-12-02T13:00:00Z"))).toBe(false); // Wed 17:00
    expect(inSchoolHours(at("2026-12-05T06:00:00Z"))).toBe(false); // Sat 10:00
  });

  it("nightly full sync runs once per day from 03:00 Tbilisi", () => {
    const nightly = tbilisiInstant(at("2026-12-02T10:00:00Z"), 3, 0);
    expect(nightly.toISOString()).toBe("2026-12-01T23:00:00.000Z");
    expect(names(at("2026-12-01T22:59:00Z"), { "nightly-full": at("2026-11-30T23:00:00Z") })).not.toContain("nightly-full");
    expect(names(at("2026-12-01T23:00:00Z"), { "nightly-full": at("2026-11-30T23:00:00Z") })).toContain("nightly-full");
    expect(names(at("2026-12-01T23:30:00Z"), { "nightly-full": at("2026-12-01T23:00:00Z") })).not.toContain("nightly-full");
  });

  it("a fresh install runs the full sync on the first tick", () => {
    expect(names(at("2026-12-02T10:00:00Z"))).toEqual(["nightly-full"]); // alone: it covers the rest
  });

  it("attendance every 30 minutes and cover every hour, only in school hours", () => {
    // Past school years already loaded (they would otherwise queue one per tick; see the history tests).
    const historyDone = Object.fromEntries(historyJobs(at("2026-12-02T06:00:00Z")).map((j) => [j.name, at("2026-11-30T10:00:00Z")]));
    const last = { ...historyDone, "nightly-full": at("2026-12-01T23:00:00Z"), assessment: at("2026-12-02T06:00:00Z"), behaviour: at("2026-12-02T06:00:00Z") };
    expect(names(at("2026-12-02T06:00:00Z"), { ...last, "attendance-recent": at("2026-12-02T05:30:00Z"), cover: at("2026-12-02T05:30:00Z") })).toEqual(["attendance-recent"]);
    expect(names(at("2026-12-02T06:00:00Z"), { ...last, "attendance-recent": at("2026-12-02T05:45:00Z"), cover: at("2026-12-02T05:00:00Z") })).toEqual(["cover"]);
    // Cron ticks drift: a tick 2 minutes early still counts.
    expect(names(at("2026-12-02T05:58:00Z"), { ...last, "attendance-recent": at("2026-12-02T05:30:00Z"), cover: at("2026-12-02T05:30:00Z") })).toEqual(["attendance-recent"]);
    // 20:00 Tbilisi: no attendance or cover runs after school.
    expect(names(at("2026-12-02T16:00:00Z"), { ...last, assessment: at("2026-12-02T15:00:00Z"), behaviour: at("2026-12-02T15:00:00Z") })).toEqual([]);
  });

  it("assessment and behaviour every 2 hours, but never during the nightly window", () => {
    const last = { "nightly-full": at("2026-12-01T23:00:00Z"), assessment: at("2026-12-02T08:00:00Z"), behaviour: at("2026-12-02T08:00:00Z") };
    expect(names(at("2026-12-02T10:00:00Z"), last)).toEqual(expect.arrayContaining(["assessment", "behaviour"]));
    expect(names(at("2026-12-02T23:00:00Z"), { ...last, "nightly-full": at("2026-12-02T23:00:00Z") })).toEqual([]); // 03:00 Tbilisi
  });

  it("every job lists real entities", () => {
    for (const j of allJobs(at("2026-12-02T10:00:00Z"))) expect(j.entities().length).toBeGreaterThan(0);
  });

  describe("history loads of past school years (D58)", () => {
    const now = at("2026-12-02T10:00:00Z");
    const settled = { "nightly-full": at("2026-12-01T23:00:00Z"), "attendance-recent": at("2026-12-02T09:50:00Z"), cover: at("2026-12-02T09:50:00Z"), assessment: at("2026-12-02T09:00:00Z"), behaviour: at("2026-12-02T09:00:00Z") };

    it("one job per past year from 2022/23, each reading exactly that year", () => {
      const jobs = historyJobs(now);
      expect(jobs.map((j) => j.name)).toEqual(["history-2022-23", "history-2023-24", "history-2024-25", "history-2025-26"]);
      expect(jobs[3]).toMatchObject({ mode: "full", once: true, window: { from: "2025-09-01", to: "2026-08-31" } });
      expect(jobs[0].entities().map((e) => e.entity)).toEqual(["Attendances", "StaffCovers"]);
      expect(historyJobYear(historyJobName(2025))).toBe("2025/26");
      expect(historyJobYear("nightly-full")).toBeNull();
      // In the summer the current year has not changed yet.
      expect(historyJobs(at("2027-08-20T10:00:00Z")).at(-1)!.name).toBe("history-2025-26");
      expect(historyJobs(at("2027-09-02T10:00:00Z")).at(-1)!.name).toBe("history-2026-27");
    });

    it("run one per tick, oldest first, after the regular jobs and only once", () => {
      expect(names(now, settled)).toEqual(["history-2022-23"]);
      expect(names(now, { ...settled, "history-2022-23": at("2026-12-02T09:30:00Z") })).toEqual(["history-2023-24"]);
      expect(names(now, { ...settled, "attendance-recent": at("2026-12-02T09:00:00Z") })).toEqual(["attendance-recent", "history-2022-23"]);
      const done = Object.fromEntries(historyJobs(now).map((j) => [j.name, at("2026-12-02T08:00:00Z")]));
      expect(names(now, { ...settled, ...done })).toEqual([]);
      // Never beside a due full sync, and never in the nightly window.
      expect(names(at("2026-12-02T10:00:00Z"))).toEqual(["nightly-full"]);
      expect(names(at("2026-12-01T23:30:00Z"), { ...settled, "nightly-full": at("2026-12-01T23:00:00Z") })).toEqual([]); // 03:30 Tbilisi
    });

    it("a history job reads the year's window; entities without a date column are left alone", () => {
      const job = historyJobs(now)[3];
      expect(planEntityRead(findEntity("Attendances")!, { mode: job.mode, window: job.window })).toEqual({
        mode: "full",
        filter: "CONVERT(DATE,calendarStartDate) >= '2025-09-01' AND CONVERT(DATE,calendarStartDate) <= '2026-08-31'",
        window: { column: "calendarStartDate", from: "2025-09-01", to: "2026-08-31" },
      });
      expect(planEntityRead(findEntity("Students")!, { mode: "full", window: job.window })).toHaveProperty("skip");
    });
  });
});

describe("incremental reads", () => {
  it("uses the documented date column in Bromcom's filter syntax", () => {
    expect(sinceDate("calendarStartDate")(new Date("2026-11-25T12:00:00Z"))).toBe("CONVERT(DATE,calendarStartDate) >= '2026-11-25'");
    expect(() => sinceDate("x'; drop")).toThrow();
  });

  it("plans each entity's read", () => {
    const since = new Date("2026-11-25T00:00:00Z");
    expect(planEntityRead(findEntity("Attendances")!, { mode: "incremental", since })).toEqual({ mode: "incremental", filter: "CONVERT(DATE,calendarStartDate) >= '2026-11-25'" });
    expect(planEntityRead(findEntity("StaffAbsences")!, { mode: "incremental", since })).toEqual({ mode: "full" });
    expect(planEntityRead(findEntity("TimeTable")!, { mode: "incremental", since })).toHaveProperty("skip");
    expect(planEntityRead(findEntity("Attendances")!, { mode: "full", now: since })).toMatchObject({ mode: "full", window: { from: "2026-09-01" } });
    expect(planEntityRead(findEntity("Students")!, { mode: "full" })).toEqual({ mode: "full" });
  });
});
