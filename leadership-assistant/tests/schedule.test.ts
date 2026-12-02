import { describe, expect, it } from "vitest";
import { findEntity } from "@/lib/bromcom/entities";
import { sinceDate } from "@/lib/bromcom/entities/filters";
import { dueJobs, inSchoolHours, JOBS, tbilisiInstant } from "@/lib/bromcom/schedule";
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
    const last = { "nightly-full": at("2026-12-01T23:00:00Z"), assessment: at("2026-12-02T06:00:00Z"), behaviour: at("2026-12-02T06:00:00Z") };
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
    for (const j of JOBS) expect(j.entities().length).toBeGreaterThan(0);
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
