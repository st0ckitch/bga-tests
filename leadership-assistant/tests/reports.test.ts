/** Fixed-layout PDF reports (D64): the spec, both reports on the fixture school, who may download them, and the assistant's tool. */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { auditLog } from "@/db/schema";
import { checkLimits } from "@/lib/ai/chat";
import { executeTool, type ToolContext } from "@/lib/ai/tools";
import { buildScope, type ScopeInfo } from "@/lib/auth/scope";
import { BadInputError, getSessionAttendance, NoAccessError } from "@/lib/data";
import { attendanceCopy, dataCoverage } from "@/lib/data/coverage";
import { EXPORTS_PER_HOUR } from "@/lib/pdf/export";
import { buildReport, checkSpec, coversText, exportReport, reportHref, specFromQuery } from "@/lib/reports";
import { briefFlags, studentBriefData, studentBriefDocument } from "@/lib/reports/studentBrief";
import { attendanceReportData, attendanceReportDocument, attendanceTitle, change } from "@/lib/reports/attendanceReport";
import { reportPeriods } from "@/lib/reports/periods";
import { describeAttendancePeriod, isWeek, periodName, semesters } from "@/lib/reports/spec";
import { hasTestDb } from "./helpers/db";
import { fixtureDb } from "./helpers/fixtureDb";

const TODAY = "2026-12-02";
const NOW = new Date("2026-12-02T08:00:00Z");
const NOV = { from: "2026-11-01", to: "2026-11-30" };

/** Every piece of text in a pdfmake content tree. */
function texts(node: unknown): string[] {
  if (typeof node === "string") return [node];
  if (Array.isArray(node)) return node.flatMap(texts);
  if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    return ["text", "stack", "columns", "ul", "ol", "table", "body", "content"].flatMap((k) => (k in o ? texts(o[k]) : []));
  }
  return [];
}
const joined = (node: unknown) => texts(node).join(" ");

describe("report specs", () => {
  it("puts a student brief in its one form: this school year so far by default, never past today", () => {
    expect(checkSpec({ kind: "student_brief", studentId: "101" }, TODAY)).toEqual({ kind: "student_brief", studentId: "101", from: "2026-09-01", to: TODAY });
    expect(checkSpec({ kind: "student_brief", studentId: "101", from: "2026-11-01", to: "2027-08-31" }, TODAY)).toMatchObject({ from: "2026-11-01", to: TODAY });
  });

  it("makes an attendance report for a week, a semester, a school year or any dates", () => {
    // No dates: this week. One day, or a link from before D65: the week that holds it.
    expect(checkSpec({ kind: "attendance" }, TODAY)).toEqual({ kind: "attendance", from: "2026-11-30", to: "2026-12-06" });
    expect(checkSpec({ kind: "attendance", from: "2026-11-05" }, TODAY)).toEqual({ kind: "attendance", from: "2026-11-02", to: "2026-11-08" });
    expect(checkSpec({ kind: "weekly_attendance", week: "2026-11-05" }, TODAY)).toEqual({ kind: "attendance", from: "2026-11-02", to: "2026-11-08" });
    // A period keeps its dates, also when it runs past today, so it keeps its name.
    expect(checkSpec({ kind: "attendance", from: "2026-09-01", to: "2027-08-31" }, TODAY)).toEqual({ kind: "attendance", from: "2026-09-01", to: "2027-08-31" });
    expect(checkSpec({ kind: "attendance", from: "2025-09-01", to: "2025-12-31" }, TODAY)).toEqual({ kind: "attendance", from: "2025-09-01", to: "2025-12-31" });
  });

  it("names weeks, semesters and school years", () => {
    expect(isWeek({ from: "2026-11-02", to: "2026-11-08" })).toBe(true);
    expect(isWeek({ from: "2026-11-03", to: "2026-11-09" })).toBe(false);
    expect(semesters(2025)).toEqual([
      { label: "Semester 1 2025/26", from: "2025-09-01", to: "2025-12-31" },
      { label: "Semester 2 2025/26", from: "2026-01-01", to: "2026-06-30" },
    ]);
    expect(periodName({ from: "2025-09-01", to: "2026-08-31" })).toBe("School year 2025/26");
    expect(periodName({ from: "2026-01-01", to: "2026-06-30" })).toBe("Semester 2 2025/26");
    expect(periodName({ from: "2025-09-02", to: "2026-08-31" })).toBeNull();
    expect(describeAttendancePeriod({ from: "2026-11-02", to: "2026-11-08" })).toBe("Week of 2 Nov to 8 Nov 2026");
    expect(describeAttendancePeriod({ from: "2025-09-01", to: "2025-12-31" })).toBe("Semester 1 2025/26 (1 Sept to 31 Dec 2025)");
    expect(attendanceTitle({ from: "2025-09-01", to: "2026-08-31" }, TODAY)).toBe("Attendance, school year 2025/26");
    expect(attendanceTitle({ from: "2026-10-01", to: "2026-10-31" }, TODAY)).toBe("Attendance, 1 Oct to 31 Oct 2026");
  });

  it("refuses what it cannot make, with a sentence for the user", () => {
    const bad = (input: Parameters<typeof checkSpec>[0]) => expect(() => checkSpec(input, TODAY)).toThrow(BadInputError);
    bad({ kind: "payroll" });
    bad({ kind: "student_brief" });
    bad({ kind: "student_brief", studentId: "1; drop table" });
    bad({ kind: "student_brief", studentId: "101", from: "2026-12-10", to: "2026-12-20" });
    bad({ kind: "student_brief", studentId: "101", from: "2026-11-31", to: "2026-12-01" });
    bad({ kind: "student_brief", studentId: "101", from: "2019-09-01", to: "2026-12-01" });
    bad({ kind: "attendance", from: "2026-12-14", to: "2026-12-20" });
    bad({ kind: "attendance", from: "next week", to: "2026-12-20" });
    bad({ kind: "attendance", from: "2026-11-08", to: "2026-11-02" });
    bad({ kind: "attendance", from: "2019-09-01", to: "2019-12-31" });
    bad({ kind: "attendance", from: "2025-01-01", to: "2026-08-31" });
    bad({ kind: "attendance", from: "2026-09-01", to: "2028-08-31" });
  });

  it("offers the school years of the chat's period picker, and marks the ones the copy has no attendance for", () => {
    // BGA's copy: AM/PM registration from September 2025, lesson registers from October 2026.
    const copy = { lesson: { from: "2026-10-01", to: "2026-12-01" }, session: { from: "2025-09-08", to: "2026-12-01" } };
    const p = reportPeriods(TODAY, copy);
    expect(p.earliest).toBe("2022-09-01");
    expect(p.years.map((y) => [y.label, y.empty])).toEqual([
      ["This school year (2026/27)", false],
      ["School year 2025/26", false],
      ["School year 2024/25", true],
      ["School year 2023/24", true],
      ["School year 2022/23", true],
    ]);
    expect(p.years[4]).toMatchObject({ from: "2022-09-01", to: "2023-08-31", year: 2022 });
    // Semester 2 of this year has not started; every earlier one is there, newest first.
    expect(p.semesters).toHaveLength(9);
    expect(p.semesters[0]).toMatchObject({ label: "Semester 1 2026/27 (1 Sept to 31 Dec 2026)", empty: false });
    expect(p.semesters[2]).toMatchObject({ label: "Semester 1 2025/26 (1 Sept to 31 Dec 2025)", year: 2025, empty: false });
    expect(p.semesters[3]).toMatchObject({ label: "Semester 2 2024/25 (1 Jan to 30 Jun 2025)", year: 2024, empty: true });
    expect(p.semesters[8]).toMatchObject({ from: "2022-09-01", to: "2022-12-31", empty: true });
    // Weeks, one school year at a time in the picker: this year's up to the current week, a whole past year.
    const weeks = (y: number) => p.weeks.filter((w) => w.year === y);
    expect(weeks(2026).slice(0, 3).map((w) => w.label)).toEqual(["This week (30 Nov to 6 Dec 2026)", "Last week (23 Nov to 29 Nov 2026)", "16 Nov to 22 Nov 2026"]);
    expect(weeks(2026).at(-1)).toMatchObject({ from: "2026-08-31", to: "2026-09-06", empty: false });
    expect(weeks(2022)).toHaveLength(53);
    expect(weeks(2022).at(-1)).toMatchObject({ from: "2022-08-29", to: "2022-09-04", empty: true });
    expect(weeks(2025).find((w) => w.from === "2025-09-01")).toMatchObject({ empty: true }); // the week before registration started
    expect(weeks(2025).find((w) => w.from === "2025-09-08")).toMatchObject({ empty: false });
    // Nothing in the copy at all: every period is marked.
    expect(reportPeriods(TODAY, { lesson: null, session: null }).years.every((y) => y.empty)).toBe(true);
    // The server takes every period the page offers.
    for (const c of [...p.years, ...p.semesters, ...p.weeks]) expect(checkSpec({ kind: "attendance", from: c.from, to: c.to }, TODAY)).toMatchObject({ kind: "attendance", from: c.from, to: c.to });
    for (const c of [...p.years, ...p.semesters]) expect(checkSpec({ kind: "student_brief", studentId: "101", from: c.from, to: c.to < TODAY ? c.to : TODAY }, TODAY)).toMatchObject({ from: c.from });
  });

  it("round-trips through the download link", () => {
    for (const spec of [checkSpec({ kind: "student_brief", studentId: "101", from: "2026-11-01", to: "2026-11-30" }, TODAY), checkSpec({ kind: "attendance", from: "2026-11-02", to: "2026-11-08" }, TODAY), checkSpec({ kind: "attendance", from: "2025-09-01", to: "2026-08-31" }, TODAY)]) {
      const href = reportHref(spec);
      expect(href.startsWith("/api/reports/pdf?")).toBe(true);
      expect(specFromQuery(new URL(href, "http://x").searchParams, TODAY)).toEqual(spec);
    }
  });

  it("writes the change on the week before in points", () => {
    expect(change(92.5, 90)).toBe("+2.5");
    expect(change(88, 90.4)).toBe("-2.4");
    expect(change(90, 90)).toBe("0.0");
    expect(change(null, 90)).toBe("");
    expect(change(90, null)).toBe("");
  });
});

describe.skipIf(!hasTestDb)("reports on the fixture school", () => {
  let db: Db;
  let tamar: ScopeInfo, david: ScopeInfo, slt: ScopeInfo;
  const user = (email: string) => ({ email, name: null, viewAs: null });
  const ctx = { preparedBy: { name: "Test Leader", email: "leader@bga.ge" }, today: TODAY, now: NOW, asOf: "attendance 2 Dec, 11:31" };
  const WEEK = { from: "2026-11-02", to: "2026-11-08" };

  beforeAll(async () => {
    db = await fixtureDb();
    tamar = await buildScope(db, { staffId: "501", roles: [] });
    david = await buildScope(db, { staffId: "502", roles: [] });
    slt = await buildScope(db, { staffId: null, roles: [{ role: "slt", scope: {} }] });
  });
  afterAll(async () => {
    await db?.$client.end();
  });

  describe("student brief", () => {
    it("holds the student's attendance, marks, behaviour and the rules that fired", async () => {
      // Giorgi (102) in November: 8 Blue Maths L L L, 8 Blue English / /; three negative events.
      const d = await studentBriefData(db, slt.scope, { studentId: "102", range: NOV, today: TODAY });
      expect(d.student).toMatchObject({ name: "Giorgi Kapanadze", tutorGroup: "8A" });
      expect(d.attendance).toMatchObject({ lessons: 5, present: 2, late: 3, absent: 0, attendancePct: 100 });
      expect(d.byClass.map((c) => c.label).sort()).toEqual(["8 Blue English", "8 Blue Maths"]);
      expect(d.behaviour).toMatchObject({ negative: 3 });
      expect(d.events).toHaveLength(3);
      expect(d.session).not.toBeNull();
      const flags = briefFlags(d);
      expect(flags).toContain("Late to 3 lessons.");
      expect(flags).toContain("3 negative behaviour events.");

      const text = joined(studentBriefDocument(d, ctx).content);
      for (const part of ["Giorgi Kapanadze", "Tutor group 8A", "1 Nov to 30 Nov 2026", "Lesson attendance", "100.0%", "8 Blue Maths", "Points to note", "Phone out", "Test Leader (leader@bga.ge)", "attendance 2 Dec, 11:31"]) expect(text).toContain(part);
      // The SEN register stays in the app: Giorgi has a provision, the brief does not say so.
      expect(text).not.toMatch(/SEN|Cognition/);
    });

    it("says when a class is over the 30% absence limit", async () => {
      // Ana (103) in 8 Blue Maths, November: N N / = 2 of 3 lessons absent.
      const d = await studentBriefData(db, slt.scope, { studentId: "103", range: NOV, today: TODAY });
      expect(d.absenceLimit).toHaveLength(1);
      expect(briefFlags(d)[0]).toBe("Over the 30% absence limit in 8 Blue Maths: absent from 2 of 3 marked lessons (66.7%).");
    });

    it("gives a teacher only their own classes of the student, and no daily registration", async () => {
      const d = await studentBriefData(db, david.scope, { studentId: "102", range: NOV, today: TODAY });
      expect(d.byClass.map((c) => c.label)).toEqual(["8 Blue English"]);
      expect(d.attendance).toMatchObject({ lessons: 2, late: 0 });
      expect(d.session).toBeNull();
      expect(d.events).toHaveLength(0);
    });

    it("is refused for a student outside the reader's access", async () => {
      await expect(studentBriefData(db, david.scope, { studentId: "104", range: NOV, today: TODAY })).rejects.toThrow(NoAccessError);
      await expect(studentBriefData(db, david.scope, { studentId: "999999", range: NOV, today: TODAY })).rejects.toThrow(NoAccessError);
    });

    it("leads with the AM/PM registration when the period has no lesson registers", async () => {
      // Nino (101) on 8 Sep 2025: present at both registrations; no lesson marks that year.
      const d = await studentBriefData(db, slt.scope, { studentId: "101", range: { from: "2025-09-01", to: "2026-08-31" }, today: TODAY });
      expect(d.attendance).toBeNull();
      expect(d.session).toMatchObject({ sessions: 2, present: 2, attendancePct: 100 });
      const text = joined(studentBriefDocument(d, ctx).content);
      for (const part of ["Registration attendance", "100.0%", "2 AM/PM sessions", "has no lesson registers for this period"]) expect(text).toContain(part);
      expect(text).not.toContain("Lesson attendance");
    });

    it("says so when the copy has no attendance marks for the period", async () => {
      // 2023/24: the fixture school, like BGA, has nothing that far back.
      const d = await studentBriefData(db, slt.scope, { studentId: "101", range: { from: "2023-09-01", to: "2024-08-31" }, today: TODAY });
      expect(d.attendance?.lessons ?? 0).toBe(0);
      expect(d.copy).toEqual({ has: false, from: "2025-09-08", to: "2026-11-04" });
      const text = joined(studentBriefDocument(d, ctx).content);
      expect(text).toContain("The app's copy of Bromcom has no attendance marks for this period: it has them from 8 Sept 2025 to 4 Nov 2026.");
      // A period with marks has no such note.
      const nov = await studentBriefData(db, slt.scope, { studentId: "101", range: NOV, today: TODAY });
      expect(nov.copy.has).toBe(true);
      expect(joined(studentBriefDocument(nov, ctx).content)).not.toContain("has no attendance marks");
    });

    it("has a line for every empty section", async () => {
      const d = await studentBriefData(db, slt.scope, { studentId: "106", range: { from: "2026-12-01", to: TODAY }, today: TODAY });
      const text = joined(studentBriefDocument(d, ctx).content);
      for (const part of ["No lesson marks for this student in this period.", "No behaviour events in this period."]) expect(text).toContain(part);
    });
  });

  describe("attendance report", () => {
    it("counts the week for the whole school, by day and by year group", async () => {
      // Week of 2 Nov: 13 lesson marks that count (6 present, 4 late, 3 absent) and one "X" that does not.
      const d = await attendanceReportData(db, slt.scope, { range: WEEK, today: TODAY });
      expect(d).toMatchObject({ range: WEEK, week: true, level: "lesson", whole: true, minAbsent: 3, minLates: 2 });
      expect(d.total).toMatchObject({ marks: 13, present: 6, late: 4, absent: 3, attendancePct: 76.9 });
      expect(d.trend.by).toBe("day");
      expect(d.trend.rows.map((r) => r.label)).toEqual(["2026-11-02", "2026-11-03", "2026-11-04"]);
      expect(d.groups.by).toBe("year group");
      expect(d.groups.rows.reduce((n, r) => n + r.marks, 0)).toBe(13);
      // Lowest attendance first.
      expect(d.groups.rows.map((r) => r.attendancePct)).toEqual([...d.groups.rows.map((r) => r.attendancePct)].sort((a, b) => (a ?? 0) - (b ?? 0)));
      // Giorgi was late three times; nobody missed three lessons (Ana missed two).
      expect(d.late).toEqual([{ studentId: "102", studentName: "Giorgi Kapanadze", lates: 3 }]);
      expect(d.mostAbsent).toEqual([]);
      // Thursday's 8 Blue Maths lesson had no register.
      expect(d.missingByTeacher).toHaveLength(1);
      expect(d.missingByTeacher[0]).toMatchObject({ staffId: "501", lessons: 4, missing: 1 });
      expect(d.overLimit.some((r) => r.studentName === "Ana Lomidze" && r.className === "8 Blue Maths")).toBe(true);

      const text = joined(attendanceReportDocument(d, { ...ctx, covers: coversText(slt) }).content);
      for (const part of ["Attendance, week of 2 Nov to 8 Nov 2026", "Whole school", "76.9%", "Attendance by year group", "Giorgi Kapanadze", "Nobody was marked absent from 3 or more lessons.", "Lessons without a register, by teacher", "Week of 26 Oct to 1 Nov 2026", "Lesson registers"]) expect(text).toContain(part);
    });

    it("gives a teacher their own classes only", async () => {
      const d = await attendanceReportData(db, david.scope, { range: WEEK, today: TODAY });
      expect(d.whole).toBe(false);
      expect(d.groups.by).toBe("class");
      expect(d.groups.rows.map((r) => r.label)).toEqual(["8 Blue English"]);
      expect(d.total).toMatchObject({ marks: 3, absent: 1 });
      expect(d.late).toEqual([]);
      expect(d.missingByTeacher).toEqual([]);
      const text = joined(attendanceReportDocument(d, { ...ctx, covers: coversText(david) }).content);
      expect(text).not.toMatch(/8 Blue Maths|9 Maths|Luka|Ana Lomidze/);
    });

    it("stops at today in a week that is still running, and has a line for every empty section", async () => {
      const d = await attendanceReportData(db, slt.scope, { range: { from: "2026-11-30", to: "2026-12-06" }, today: TODAY });
      expect(d.countedTo).toBe(TODAY);
      const text = joined(attendanceReportDocument(d, { ...ctx, covers: "Whole school" }).content);
      for (const part of ["This week is still running", "No lesson marks in this week."]) expect(text).toContain(part);
    });

    it("covers a longer period by week, with the 30% rule over the period itself", async () => {
      const range = { from: "2026-09-01", to: "2027-08-31" };
      const d = await attendanceReportData(db, slt.scope, { range, today: TODAY });
      expect(d).toMatchObject({ week: false, level: "lesson", countedTo: TODAY, minAbsent: 1, minLates: 3, previous: null, limitRange: { from: "2026-09-01", to: TODAY } });
      // The week of 2 Nov and the Friday before it (one absence on 30 Oct).
      expect(d.total).toMatchObject({ marks: 14, absent: 4 });
      expect(d.trend).toEqual({ by: "week", rows: [{ label: "2026-10-26", attendancePct: 0 }, { label: "2026-11-02", attendancePct: 76.9 }] });
      expect(d.mostAbsent[0]).toMatchObject({ name: "Ana Lomidze", absent: 3 });
      expect(d.late).toEqual([{ studentId: "102", studentName: "Giorgi Kapanadze", lates: 3 }]);
      const text = joined(attendanceReportDocument(d, { ...ctx, covers: "Whole school" }).content);
      for (const part of ["Attendance, school year 2026/27", "Attendance by week", "Most lessons missed", "Late 3 or more times", "This period is still running", "Over the 30% absence limit"]) expect(text).toContain(part);
      expect(text).not.toMatch(/Week before|Change/);
    });

    it("uses the AM/PM registration for a period with no lesson registers, and says so", async () => {
      // 2025/26: only registration marks, on 8 Sep 2025.
      const range = { from: "2025-09-01", to: "2026-08-31" };
      const d = await attendanceReportData(db, slt.scope, { range, today: TODAY });
      const direct = (await getSessionAttendance(db, slt.scope, { range, groupBy: "total" })).rows[0];
      expect(d.level).toBe("session");
      expect(d.total).toMatchObject({ marks: direct.sessions, present: direct.present, late: direct.late, absent: direct.absent, attendancePct: direct.attendancePct });
      expect(d.total!.marks).toBeGreaterThan(0);
      expect(d.groups.by).toBe("year group");
      expect(d.overLimit).toEqual([]);
      expect(d.missingByTeacher).toEqual([]);
      const text = joined(attendanceReportDocument(d, { ...ctx, covers: "Whole school" }).content);
      for (const part of ["Attendance, school year 2025/26", "Registration attendance", "AM/PM registration (no lesson registers in this period)", "has no lesson registers for this period", "Sessions"]) expect(text).toContain(part);
      expect(text).not.toMatch(/30% absence limit|without a register/);
    });

    it("makes a report for a year the copy has nothing for, and says why it is empty", async () => {
      expect(attendanceCopy(await dataCoverage(db), "2022-09-01", "2023-08-31")).toEqual({ has: false, from: "2025-09-08", to: "2026-11-04" });
      const d = await attendanceReportData(db, slt.scope, { range: { from: "2022-09-01", to: "2023-08-31" }, today: TODAY });
      expect(d).toMatchObject({ level: "lesson", total: null, mostAbsent: [], late: [], copy: { has: false } });
      const text = joined(attendanceReportDocument(d, { ...ctx, covers: "Whole school" }).content);
      for (const part of [
        "Attendance, school year 2022/23",
        "The app's copy of Bromcom has no attendance marks for this period: it has them from 8 Sept 2025 to 4 Nov 2026.",
        "None: the copy has no attendance marks for this period",
        "No lesson marks in this period.",
      ])
        expect(text).toContain(part);
      // A week inside the copy's dates with no marks is just an empty week.
      const quiet = await attendanceReportData(db, slt.scope, { range: { from: "2026-10-12", to: "2026-10-18" }, today: TODAY });
      expect(quiet).toMatchObject({ total: null, copy: { has: true } });
      expect(joined(attendanceReportDocument(quiet, { ...ctx, covers: "Whole school" }).content)).not.toContain("has no attendance marks");
      // A week after the copy's last mark (a sync that has fallen behind) gets the note too.
      const after = await attendanceReportData(db, slt.scope, { range: { from: "2026-11-30", to: "2026-12-06" }, today: TODAY });
      expect(joined(attendanceReportDocument(after, { ...ctx, covers: "Whole school" }).content)).toContain("has no attendance marks for this week");
    });

    it("gives a subject teacher no registration marks: an empty report, not someone else's data", async () => {
      const d = await attendanceReportData(db, david.scope, { range: { from: "2025-09-01", to: "2025-12-31" }, today: TODAY });
      expect(d.level).toBe("lesson");
      expect(d.total).toBeNull();
      const text = joined(attendanceReportDocument(d, { ...ctx, covers: coversText(david) }).content);
      expect(text).toContain("Attendance, semester 1 2025/26");
      expect(text).toContain("No lesson marks in this period.");
      expect(text).not.toMatch(/Nino|Giorgi|Ana Lomidze/);
    });
  });

  describe("downloads", () => {
    it("makes each report as a PDF file with a plain file name, and records the download", async () => {
      const brief = await exportReport(db, user("leader@bga.ge"), slt, checkSpec({ kind: "student_brief", studentId: "101", from: NOV.from, to: NOV.to }, TODAY), TODAY, NOW);
      expect(brief.ok).toBe(true);
      if (!brief.ok) return;
      expect(brief.filename).toBe("bga-student-brief-nino-beridze-2026-11-30.pdf");
      expect(brief.pdf.subarray(0, 5).toString()).toBe("%PDF-");

      const weekly = await exportReport(db, user("leader@bga.ge"), slt, checkSpec({ kind: "attendance", from: "2026-11-04" }, TODAY), TODAY, NOW);
      expect(weekly.ok).toBe(true);
      if (!weekly.ok) return;
      expect(weekly.filename).toBe("bga-weekly-attendance-2026-11-02.pdf");
      expect(weekly.pdf.subarray(0, 5).toString()).toBe("%PDF-");

      const year = await exportReport(db, user("leader@bga.ge"), slt, checkSpec({ kind: "attendance", from: "2025-09-01", to: "2026-08-31" }, TODAY), TODAY, NOW);
      expect(year).toMatchObject({ ok: true, filename: "bga-attendance-2025-09-01-to-2026-08-31.pdf" });

      const rows = await db.select().from(auditLog).where(eq(auditLog.userEmail, "leader@bga.ge")).orderBy(auditLog.id);
      expect(rows.map((r) => r.outcome)).toEqual(["exported", "exported", "exported"]);
      expect(rows[2].question).toContain("School year 2025/26 (1 Sept 2025 to 31 Aug 2026) (Whole school; AM/PM registration)");
      expect(rows[0].question).toContain("Student brief: Nino Beridze");
      expect(rows[1].question).toContain("Attendance report: Week of 2 Nov to 8 Nov 2026 (Whole school; lesson registers)");
      expect(rows.every((r) => r.costUsd === 0)).toBe(true);
    }, 30_000);

    it("refuses a student outside the reader's access, and records the attempt", async () => {
      const r = await exportReport(db, user("david@bga.ge"), david, checkSpec({ kind: "student_brief", studentId: "104" }, TODAY), TODAY, NOW);
      expect(r).toEqual({ ok: false, status: 403, error: "You do not have access to this student's data." });
      const rows = await db.select().from(auditLog).where(eq(auditLog.userEmail, "david@bga.ge"));
      expect(rows.map((x) => x.outcome)).toEqual(["refused"]);
      expect(rows[0].question).not.toMatch(/Luka|Tsiklauri/);
    });

    it("shares the hourly limit of chat PDFs, and downloads are not questions", async () => {
      process.env.RATE_LIMIT_PER_HOUR = "1";
      expect(await checkLimits(db, "leader@bga.ge")).toBeNull();
      await db.insert(auditLog).values(Array.from({ length: EXPORTS_PER_HOUR }, () => ({ userEmail: "busy@bga.ge", question: "Downloaded", outcome: "exported" })));
      expect(await exportReport(db, user("busy@bga.ge"), slt, checkSpec({ kind: "attendance" }, TODAY), TODAY)).toMatchObject({ ok: false, status: 429 });
    });

    it("names the reader, not the account, when an admin views as a teacher", async () => {
      const built = await buildReport(db, { email: "admin@bga.ge", name: "Admin" }, tamar, checkSpec({ kind: "attendance", from: "2026-11-02", to: "2026-11-08" }, TODAY), TODAY, NOW);
      expect(built.title).toContain(tamar.staffName ?? "");
      expect(built.title).not.toContain("Whole school");
    }, 30_000);
  });

  describe("the assistant's create_report tool", () => {
    const tool = (info: ScopeInfo): ToolContext => ({ db, info, today: TODAY, results: [], display: [] });

    it("puts a download card under the answer", async () => {
      const c = tool(slt);
      const out = await executeTool(c, "create_report", { kind: "student_brief", student_id: "101", from: "2026-11-01", to: "2026-11-30" });
      expect(out.isError).toBe(false);
      expect(c.display).toEqual([
        { type: "report", kind: "student_brief", title: "Student brief: Nino Beridze", description: expect.stringContaining("1 Nov to 30 Nov 2026"), href: "/api/reports/pdf?kind=student_brief&student=101&from=2026-11-01&to=2026-11-30" },
      ]);
      // Asked twice in one answer: still one card.
      await executeTool(c, "create_report", { kind: "student_brief", student_id: "101", from: "2026-11-01", to: "2026-11-30" });
      expect(c.display).toHaveLength(1);

      await executeTool(c, "create_report", { kind: "attendance", from: "2026-11-02", to: "2026-11-08" });
      expect(c.display[1]).toMatchObject({ type: "report", kind: "attendance", title: "Weekly attendance report", description: "Week of 2 Nov to 8 Nov 2026 · Whole school", href: "/api/reports/pdf?kind=attendance&from=2026-11-02&to=2026-11-08" });
      await executeTool(c, "create_report", { kind: "attendance", from: "2025-09-01", to: "2025-12-31" });
      expect(c.display[2]).toMatchObject({ title: "Attendance report", description: "Semester 1 2025/26 (1 Sept to 31 Dec 2025) · Whole school", href: "/api/reports/pdf?kind=attendance&from=2025-09-01&to=2025-12-31" });
    });

    it("says no access for a student the user may not see, and shows nothing", async () => {
      const c = tool(david);
      const out = await executeTool(c, "create_report", { kind: "student_brief", student_id: "104" });
      expect(out).toMatchObject({ isError: true, error: "no_access" });
      expect(out.content).not.toMatch(/Luka|Tsiklauri/);
      expect(c.display).toEqual([]);
    });

    it("explains a request it cannot make", async () => {
      const c = tool(slt);
      expect(await executeTool(c, "create_report", { kind: "student_brief" })).toMatchObject({ isError: true, error: "bad_input" });
      expect(await executeTool(c, "create_report", { kind: "attendance", from: "2027-01-04", to: "2027-01-10" })).toMatchObject({ isError: true, error: "bad_input" });
      expect(c.display).toEqual([]);
    });
  });
});
