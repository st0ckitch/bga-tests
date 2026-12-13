/** Fixed-layout PDF reports (D64): the spec, both reports on the fixture school, who may download them, and the assistant's tool. */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { auditLog } from "@/db/schema";
import { checkLimits } from "@/lib/ai/chat";
import { executeTool, type ToolContext } from "@/lib/ai/tools";
import { buildScope, type ScopeInfo } from "@/lib/auth/scope";
import { BadInputError, NoAccessError } from "@/lib/data";
import { EXPORTS_PER_HOUR } from "@/lib/pdf/export";
import { buildReport, checkSpec, coversText, exportReport, reportHref, specFromQuery } from "@/lib/reports";
import { briefFlags, studentBriefData, studentBriefDocument } from "@/lib/reports/studentBrief";
import { change, weeklyAttendanceData, weeklyAttendanceDocument } from "@/lib/reports/weeklyAttendance";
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

  it("turns any day into the Monday of its week", () => {
    expect(checkSpec({ kind: "weekly_attendance", week: "2026-11-05" }, TODAY)).toEqual({ kind: "weekly_attendance", week: "2026-11-02" });
    expect(checkSpec({ kind: "weekly_attendance" }, TODAY)).toEqual({ kind: "weekly_attendance", week: "2026-11-30" });
  });

  it("refuses what it cannot make, with a sentence for the user", () => {
    const bad = (input: Parameters<typeof checkSpec>[0]) => expect(() => checkSpec(input, TODAY)).toThrow(BadInputError);
    bad({ kind: "payroll" });
    bad({ kind: "student_brief" });
    bad({ kind: "student_brief", studentId: "1; drop table" });
    bad({ kind: "student_brief", studentId: "101", from: "2026-12-10", to: "2026-12-20" });
    bad({ kind: "student_brief", studentId: "101", from: "2026-11-31", to: "2026-12-01" });
    bad({ kind: "student_brief", studentId: "101", from: "2019-09-01", to: "2026-12-01" });
    bad({ kind: "weekly_attendance", week: "2026-12-14" });
    bad({ kind: "weekly_attendance", week: "next week" });
  });

  it("round-trips through the download link", () => {
    for (const spec of [checkSpec({ kind: "student_brief", studentId: "101", from: "2026-11-01", to: "2026-11-30" }, TODAY), checkSpec({ kind: "weekly_attendance", week: "2026-11-02" }, TODAY)]) {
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
  const ctx = { preparedBy: { name: "Test Leader", email: "leader@bga.ge" }, now: NOW, asOf: "attendance 2 Dec, 11:31" };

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

    it("has a line for every empty section", async () => {
      const d = await studentBriefData(db, slt.scope, { studentId: "106", range: { from: "2026-12-01", to: TODAY }, today: TODAY });
      const text = joined(studentBriefDocument(d, ctx).content);
      for (const part of ["No lesson marks for this student in this period.", "No behaviour events in this period."]) expect(text).toContain(part);
    });
  });

  describe("weekly attendance", () => {
    it("counts the week for the whole school, by day and by year group", async () => {
      // Week of 2 Nov: 13 lesson marks that count (6 present, 4 late, 3 absent) and one "X" that does not.
      const d = await weeklyAttendanceData(db, slt.scope, { monday: "2026-11-02", today: TODAY });
      expect(d.week).toEqual({ from: "2026-11-02", to: "2026-11-08" });
      expect(d.whole).toBe(true);
      expect(d.total).toMatchObject({ lessons: 13, present: 6, late: 4, absent: 3, attendancePct: 76.9 });
      expect(d.byDay.map((r) => r.day)).toEqual(["2026-11-02", "2026-11-03", "2026-11-04"]);
      expect(d.groups.by).toBe("year group");
      expect(d.groups.rows.reduce((n, r) => n + r.lessons, 0)).toBe(13);
      // Lowest attendance first.
      expect(d.groups.rows.map((r) => r.attendancePct)).toEqual([...d.groups.rows.map((r) => r.attendancePct)].sort((a, b) => (a ?? 0) - (b ?? 0)));
      // Giorgi was late three times; nobody missed three lessons (Ana missed two).
      expect(d.late).toEqual([{ studentId: "102", studentName: "Giorgi Kapanadze", lates: 3 }]);
      expect(d.mostAbsent).toEqual([]);
      // Thursday's 8 Blue Maths lesson had no register.
      expect(d.missingByTeacher).toHaveLength(1);
      expect(d.missingByTeacher[0]).toMatchObject({ staffId: "501", lessons: 4, missing: 1 });
      expect(d.overLimit.some((r) => r.studentName === "Ana Lomidze" && r.className === "8 Blue Maths")).toBe(true);

      const text = joined(weeklyAttendanceDocument(d, { ...ctx, covers: coversText(slt) }).content);
      for (const part of ["Attendance, week of 2 Nov to 8 Nov 2026", "Whole school", "76.9%", "Attendance by year group", "Giorgi Kapanadze", "Nobody was marked absent from 3 or more lessons.", "Lessons without a register, by teacher", "Week of 26 Oct to 1 Nov 2026"]) expect(text).toContain(part);
    });

    it("gives a teacher their own classes only", async () => {
      const d = await weeklyAttendanceData(db, david.scope, { monday: "2026-11-02", today: TODAY });
      expect(d.whole).toBe(false);
      expect(d.groups.by).toBe("class");
      expect(d.groups.rows.map((r) => r.label)).toEqual(["8 Blue English"]);
      expect(d.total).toMatchObject({ lessons: 3, absent: 1 });
      expect(d.late).toEqual([]);
      expect(d.missingByTeacher).toEqual([]);
      const text = joined(weeklyAttendanceDocument(d, { ...ctx, covers: coversText(david) }).content);
      expect(text).not.toMatch(/8 Blue Maths|9 Maths|Luka|Ana Lomidze/);
    });

    it("stops at today in a week that is still running, and has a line for every empty section", async () => {
      const d = await weeklyAttendanceData(db, slt.scope, { monday: "2026-11-30", today: TODAY });
      expect(d.countedTo).toBe(TODAY);
      const text = joined(weeklyAttendanceDocument(d, { ...ctx, covers: "Whole school" }).content);
      for (const part of ["This week is still running", "No lesson marks in this week."]) expect(text).toContain(part);
    });
  });

  describe("downloads", () => {
    it("makes each report as a PDF file with a plain file name, and records the download", async () => {
      const brief = await exportReport(db, user("leader@bga.ge"), slt, checkSpec({ kind: "student_brief", studentId: "101", from: NOV.from, to: NOV.to }, TODAY), TODAY, NOW);
      expect(brief.ok).toBe(true);
      if (!brief.ok) return;
      expect(brief.filename).toBe("bga-student-brief-nino-beridze-2026-11-30.pdf");
      expect(brief.pdf.subarray(0, 5).toString()).toBe("%PDF-");

      const weekly = await exportReport(db, user("leader@bga.ge"), slt, checkSpec({ kind: "weekly_attendance", week: "2026-11-04" }, TODAY), TODAY, NOW);
      expect(weekly.ok).toBe(true);
      if (!weekly.ok) return;
      expect(weekly.filename).toBe("bga-weekly-attendance-2026-11-02.pdf");
      expect(weekly.pdf.subarray(0, 5).toString()).toBe("%PDF-");

      const rows = await db.select().from(auditLog).where(eq(auditLog.userEmail, "leader@bga.ge"));
      expect(rows.map((r) => r.outcome)).toEqual(["exported", "exported"]);
      expect(rows[0].question).toContain("Student brief: Nino Beridze");
      expect(rows[1].question).toContain("Weekly attendance report: week of 2 Nov to 8 Nov 2026 (Whole school)");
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
      expect(await exportReport(db, user("busy@bga.ge"), slt, checkSpec({ kind: "weekly_attendance" }, TODAY), TODAY)).toMatchObject({ ok: false, status: 429 });
    });

    it("names the reader, not the account, when an admin views as a teacher", async () => {
      const built = await buildReport(db, { email: "admin@bga.ge", name: "Admin" }, tamar, checkSpec({ kind: "weekly_attendance", week: "2026-11-02" }, TODAY), TODAY, NOW);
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

      await executeTool(c, "create_report", { kind: "weekly_attendance", week: "2026-11-05" });
      expect(c.display[1]).toMatchObject({ type: "report", kind: "weekly_attendance", description: "Week of 2 Nov to 8 Nov 2026 · Whole school", href: "/api/reports/pdf?kind=weekly_attendance&week=2026-11-02" });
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
      expect(await executeTool(c, "create_report", { kind: "weekly_attendance", week: "2027-01-04" })).toMatchObject({ isError: true, error: "bad_input" });
      expect(c.display).toEqual([]);
    });
  });
});
