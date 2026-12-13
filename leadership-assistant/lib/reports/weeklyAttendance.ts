/**
 * Weekly attendance report (DECISIONS.md D64): one school week, Monday to Sunday, for everything
 * the reader may see: the whole school by year group for leadership, their own classes for everyone
 * else. Lesson marks only, compared with the week before, with the lists a pastoral meeting works
 * through (most absent, late, over the 30% limit) and how complete the registers were.
 */
import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import type { Db } from "@/db";
import { describeDays } from "@/lib/ai/period";
import {
  getAbsenceLimit,
  getAttendance,
  getLateStudents,
  getRegisterCompletion,
  NoAccessError,
  registersThin,
  registerSummary,
  share,
  type AbsenceLimitRow,
  type AttendanceRow,
  type DateRange,
  type LateRow,
  type RegisterCompletionRow,
  type RegisterSummary,
  type Scope,
} from "@/lib/data";
import { chartSvg } from "@/lib/pdf/chart";
import { dataGrid } from "@/lib/pdf/table";
import { CONTENT_WIDTH } from "@/lib/pdf/text";
import { addDays, schoolYear } from "@/lib/ui/dates";
import { callout, count, dateTime, follow, heading, pct, plural, quiet, reportDocument, small, tiles, type ReportTile, type Tone } from "./layout";

export interface GroupRow {
  label: string;
  lessons: number;
  present: number;
  late: number;
  absent: number;
  attendancePct: number | null;
  /** The same group in the week before; null when it had no marks. */
  previousPct: number | null;
}

export interface WeeklyAttendanceData {
  /** Monday to Sunday. */
  week: DateRange;
  /** The last day counted: Sunday, or today when the week is still running. */
  countedTo: string;
  whole: boolean;
  total: AttendanceRow | null;
  previous: AttendanceRow | null;
  byDay: { day: string; attendancePct: number | null; lessons: number }[];
  groups: { by: "year group" | "class"; rows: GroupRow[] };
  /** Students with the most lessons missed in the week (at least MIN_ABSENT). */
  mostAbsent: AttendanceRow[];
  late: LateRow[];
  /** Over the 30% absence limit, from 1 September to the end of the week. */
  overLimit: AbsenceLimitRow[];
  registers: RegisterSummary | null;
  /** Teachers with lessons without a register in the week, most missing first. */
  missingByTeacher: RegisterCompletionRow[];
}

export const WEEKLY = { minAbsent: 3, minLates: 2, students: 15, groups: 40, teachers: 12, overLimit: 15 };

/** Runs one lookup; "no access" becomes null so one section never breaks the report. */
async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof NoAccessError) return null;
    throw e;
  }
}

/** `monday` must be the Monday of the week (see weekOf in lib/ai/period.ts). */
export async function weeklyAttendanceData(db: Db, scope: Scope, f: { monday: string; today: string }): Promise<WeeklyAttendanceData> {
  const week = { from: f.monday, to: addDays(f.monday, 6) };
  const countedTo = week.to < f.today ? week.to : f.today;
  const range = { from: week.from, to: countedTo < week.from ? week.from : countedTo };
  const prev = { from: addDays(week.from, -7), to: addDays(week.from, -1) };
  const whole = !!scope.all;
  const by = whole ? "year_group" : "class";

  const [total, previous, days, groups, prevGroups, students, late, limit, registers, completion] = await Promise.all([
    safe(() => getAttendance(db, scope, { range, groupBy: "total" })),
    safe(() => getAttendance(db, scope, { range: prev, groupBy: "total" })),
    safe(() => getAttendance(db, scope, { range, groupBy: "day" })),
    safe(() => getAttendance(db, scope, { range, groupBy: by })),
    safe(() => getAttendance(db, scope, { range: prev, groupBy: by })),
    safe(() => getAttendance(db, scope, { range, groupBy: "student" })),
    safe(() => getLateStudents(db, scope, { range, minLates: WEEKLY.minLates })),
    safe(() => getAbsenceLimit(db, scope, { range: { from: schoolYear(range.to).from, to: range.to } })),
    safe(() => registerSummary(db, scope, { range: week, today: f.today })),
    safe(() => getRegisterCompletion(db, scope, { range, today: f.today })),
  ]);

  const before = new Map((prevGroups?.rows ?? []).map((r) => [r.key, r.attendancePct]));
  return {
    week,
    countedTo: range.to,
    whole,
    total: total?.rows[0] ?? null,
    previous: previous?.rows[0] ?? null,
    byDay: (days?.rows ?? []).filter((r) => r.label).map((r) => ({ day: r.label as string, attendancePct: r.attendancePct, lessons: r.lessons })),
    groups: {
      by: whole ? "year group" : "class",
      rows: (groups?.rows ?? [])
        .filter((r) => r.lessons > 0)
        .map((r) => ({ label: r.label ?? "Unknown", lessons: r.lessons, present: r.present, late: r.late, absent: r.absent, attendancePct: r.attendancePct, previousPct: before.get(r.key) ?? null }))
        .sort((a, b) => (a.attendancePct ?? 101) - (b.attendancePct ?? 101) || a.label.localeCompare(b.label, undefined, { numeric: true })),
    },
    mostAbsent: (students?.rows ?? []).filter((r) => r.absent >= WEEKLY.minAbsent).sort((a, b) => b.absent - a.absent || (a.attendancePct ?? 0) - (b.attendancePct ?? 0) || (a.label ?? "").localeCompare(b.label ?? "")),
    late: late?.rows ?? [],
    overLimit: (limit?.rows ?? []).filter((r) => r.status === "over"),
    registers,
    missingByTeacher: (completion?.rows ?? []).filter((r) => r.missing > 0).sort((a, b) => b.missing - a.missing || (a.teacherName ?? "").localeCompare(b.teacherName ?? "")),
  };
}

const attendanceTone = (v: number | null): Tone => (v === null ? "neutral" : v >= 95 ? "good" : v >= 90 ? "neutral" : v >= 85 ? "warn" : "bad");

/** "+1.2" / "-0.4" / "0.0" percentage points against the week before; "" when either side is missing. */
export function change(now: number | null, before: number | null): string {
  if (now === null || before === null) return "";
  const d = Math.round((now - before) * 10) / 10;
  return `${d > 0 ? "+" : d < 0 ? "-" : ""}${Math.abs(d).toFixed(1)}`;
}

const weekday = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export interface WeeklyContext {
  preparedBy: { name: string | null; email: string };
  /** What the reader can see, in a few words: "Whole school", "Your 4 classes". */
  covers: string;
  now: Date;
  asOf: string;
}

/** The report as a PDF document: pure, so it can be tested without rendering. */
export function weeklyAttendanceDocument(d: WeeklyAttendanceData, ctx: WeeklyContext): TDocumentDefinitions {
  const t = d.total;
  const marked = t?.lessons ?? 0;
  const running = d.countedTo < d.week.to;
  const delta = change(t?.attendancePct ?? null, d.previous?.attendancePct ?? null);
  const reg = d.registers;
  const thin = !!reg && reg.lessons > 0 && registersThin({ ...reg, sessionMarks: null, sessionsExpected: null });
  const missing = reg ? reg.lessons - reg.withRegister : null;

  const head: ReportTile[] = [
    {
      label: "Lesson attendance",
      value: marked > 0 ? pct(t!.attendancePct) : null,
      note: marked === 0 ? "No lesson marks in this week" : delta ? `${delta} points on the week before (${pct(d.previous!.attendancePct)})` : "No marks in the week before to compare",
      tone: marked > 0 && !thin ? attendanceTone(t!.attendancePct) : "neutral",
    },
    { label: "Lesson marks", value: marked > 0 ? count(marked) : null, note: marked > 0 ? `${count(t!.absent)} absent, ${count(t!.late)} late` : "No lesson marks in this week", tone: "neutral" },
    { label: `Absent from ${WEEKLY.minAbsent}+ lessons`, value: count(d.mostAbsent.length), note: "Students, this week", tone: d.mostAbsent.length ? "warn" : "good" },
    { label: "Over the 30% limit", value: count(d.overLimit.length), note: "Student and class, since 1 September", tone: d.overLimit.length ? "bad" : "good" },
    {
      label: "Lessons without a register",
      value: missing === null ? null : count(missing),
      note: reg ? `of ${plural(reg.lessons, "timetabled lesson")}, up to ${describeDays(reg.to, reg.to)}` : "No timetabled lessons counted yet",
      tone: missing ? "warn" : missing === 0 ? "good" : "neutral",
    },
  ];

  const content: Content[] = [tiles(head)];
  if (thin)
    content.push(
      callout(
        `Registers are incomplete in Bromcom: ${share(reg!.withRegister, reg!.lessons)}% of this week's timetabled lessons (${count(reg!.withRegister)} of ${count(reg!.lessons)}) have a register. ` +
          "Every attendance figure below covers only lessons with a register, and a lesson without one is not counted as an absence.",
      ),
    );
  if (running) content.push(small(`This week is still running: figures are up to ${describeDays(d.countedTo, d.countedTo)}.`));

  if (d.byDay.length >= 2) {
    const svg = chartSvg({ chart: "bar", x: "Day", y: ["Attendance %"], rows: d.byDay.map((r) => ({ Day: weekday(r.day), "Attendance %": r.attendancePct })) }, CONTENT_WIDTH, 130);
    if (svg) {
      content.push(heading("days", "Attendance by day", "% of lesson marks present or late"));
      content.push(follow("days", { stack: [{ svg, width: CONTENT_WIDTH }], unbreakable: true }));
    }
  }

  content.push(heading("groups", `Attendance by ${d.groups.by}`, d.groups.rows.length ? "lowest first; change is in percentage points on the week before" : ""));
  if (d.groups.rows.length) {
    const shown = d.groups.rows.slice(0, WEEKLY.groups);
    const name = d.groups.by === "year group" ? "Year group" : "Class";
    content.push(
      follow(
        "groups",
        dataGrid(
          [name, "Lesson marks", "Present", "Late", "Absent", "Attendance %", "Week before %", "Change"],
          shown.map((r) => ({ [name]: r.label, "Lesson marks": r.lessons, Present: r.present, Late: r.late, Absent: r.absent, "Attendance %": r.attendancePct, "Week before %": r.previousPct, Change: change(r.attendancePct, r.previousPct) })),
        ),
      ),
    );
    if (d.groups.rows.length > shown.length) content.push(small(`The ${shown.length} lowest of ${plural(d.groups.rows.length, d.groups.by === "year group" ? "year group" : "class", d.groups.by === "year group" ? "year groups" : "classes")} are shown; ask the assistant for the rest.`));
  } else content.push(follow("groups", quiet("No lesson marks in this week.")));

  content.push(heading("absent", `Absent from ${WEEKLY.minAbsent} or more lessons`, d.mostAbsent.length ? `${plural(d.mostAbsent.length, "student")}, most lessons missed first` : ""));
  if (d.mostAbsent.length) {
    const shown = d.mostAbsent.slice(0, WEEKLY.students);
    content.push(follow("absent", dataGrid(["Student", "Absent", "Late", "Lesson marks", "Attendance %"], shown.map((r) => ({ Student: r.label ?? "Unknown", Absent: r.absent, Late: r.late, "Lesson marks": r.lessons, "Attendance %": r.attendancePct })))));
    if (d.mostAbsent.length > shown.length) content.push(small(`Showing ${shown.length} of ${count(d.mostAbsent.length)}; ask the assistant for the full list.`));
  } else content.push(follow("absent", quiet(marked > 0 ? `Nobody was marked absent from ${WEEKLY.minAbsent} or more lessons.` : "No lesson marks in this week.")));

  content.push(heading("late", `Late ${WEEKLY.minLates} or more times`, d.late.length ? plural(d.late.length, "student") : ""));
  if (d.late.length) {
    const shown = d.late.slice(0, WEEKLY.students);
    content.push(follow("late", dataGrid(["Student", "Times late"], shown.map((r) => ({ Student: r.studentName ?? "Unknown", "Times late": r.lates })))));
    if (d.late.length > shown.length) content.push(small(`Showing ${shown.length} of ${count(d.late.length)}; ask the assistant for the full list.`));
  } else content.push(follow("late", quiet(marked > 0 ? `Nobody was late ${WEEKLY.minLates} or more times.` : "No lesson marks in this week.")));

  content.push(heading("limit", "Over the 30% absence limit", d.overLimit.length ? `${plural(d.overLimit.length, "student and class", "students and classes")}, 1 September to ${describeDays(d.countedTo, d.countedTo)}, highest first` : ""));
  if (d.overLimit.length) {
    const shown = d.overLimit.slice(0, WEEKLY.overLimit);
    content.push(follow("limit", dataGrid(["Student", "Class", "Absent", "Lesson marks", "Absence %"], shown.map((r) => ({ Student: r.studentName ?? "Unknown", Class: r.className ?? "", Absent: r.absent, "Lesson marks": r.lessons, "Absence %": r.absencePct })))));
    if (d.overLimit.length > shown.length) content.push(small(`Showing ${shown.length} of ${count(d.overLimit.length)}; ask the assistant for the full list.`));
  } else content.push(follow("limit", quiet("Nobody is over the limit so far this school year.")));

  content.push(heading("registers", "Lessons without a register, by teacher", d.missingByTeacher.length ? "most missing first" : ""));
  if (d.missingByTeacher.length) {
    const shown = d.missingByTeacher.slice(0, WEEKLY.teachers);
    content.push(follow("registers", dataGrid(["Teacher", "Lessons", "Without a register", "Completed %"], shown.map((r) => ({ Teacher: r.teacherName ?? "No teacher on the timetable", Lessons: r.lessons, "Without a register": r.missing, "Completed %": r.completionPct })))));
    if (d.missingByTeacher.length > shown.length) content.push(small(`Showing ${shown.length} of ${plural(d.missingByTeacher.length, "teacher")}; ask the assistant for the full list.`));
  } else content.push(follow("registers", quiet(reg ? "Every lesson so far has a register." : "No timetabled lessons counted yet.")));

  content.push(small(`This report shows what ${ctx.preparedBy.name ?? ctx.preparedBy.email} may see in the app. Figures are lesson marks from the app's copy of Bromcom at the time above; later changes in Bromcom are not in this file.`));

  const by = ctx.preparedBy.name ? `${ctx.preparedBy.name} (${ctx.preparedBy.email})` : ctx.preparedBy.email;
  return reportDocument({
    kind: "Weekly attendance",
    title: `Attendance, week of ${describeDays(d.week.from, d.week.to)}`,
    subtitle: ctx.covers,
    meta: [
      ["Compared with", `Week of ${describeDays(addDays(d.week.from, -7), addDays(d.week.from, -1))}`],
      ["Prepared", `${dateTime(ctx.now)} (Tbilisi time) by ${by}`],
      ["Data as of", ctx.asOf],
    ],
    content,
  });
}
