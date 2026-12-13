/**
 * Attendance report (DECISIONS.md D64, D65): a week, a semester, a school year or any dates, for
 * everything the reader may see. Lesson registers are used where the period has them; a period
 * that has none (BGA before September 2026) uses the AM/PM registration of each school day
 * instead, for readers who see students' daily record. The two are never mixed (D59). A single
 * week, Monday to Sunday, is compared with the week before and drawn by day; a longer period is
 * drawn by week.
 */
import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import type { Db } from "@/db";
import { describeDays } from "@/lib/ai/period";
import {
  getAbsenceLimit,
  getAttendance,
  getLateStudents,
  getRegisterCompletion,
  getSessionAttendance,
  getSessionLateStudents,
  NoAccessError,
  registerSummary,
  REGISTER_WARN_PCT,
  share,
  type AbsenceLimitRow,
  type DateRange,
  type LateRow,
  type RegisterCompletionRow,
  type RegisterSummary,
  type Scope,
} from "@/lib/data";
import { attendanceCopy, dataCoverage, type AttendanceCopy } from "@/lib/data/coverage";
import { chartSvg } from "@/lib/pdf/chart";
import { dataGrid } from "@/lib/pdf/table";
import { CONTENT_WIDTH } from "@/lib/pdf/text";
import { addDays, schoolYear } from "@/lib/ui/dates";
import { callout, count, dateTime, follow, heading, pct, plural, quiet, reportDocument, small, tiles, type ReportTile, type Tone } from "./layout";
import { isWeek, periodName } from "./spec";

/** Marks that count: present, late and absent. `marks` is lessons or AM/PM sessions. */
export interface Totals {
  marks: number;
  present: number;
  late: number;
  absent: number;
  attendancePct: number | null;
}

export interface GroupRow extends Totals {
  label: string;
  /** The same group in the week before (weekly reports only); null when it had no marks. */
  previousPct: number | null;
}

export interface StudentRow extends Totals {
  name: string;
}

export interface AttendanceReportData {
  range: DateRange;
  /** The last day counted: the period's end, or today when it is still running. */
  countedTo: string;
  /** Monday to Sunday: compared with the week before. */
  week: boolean;
  /** Which marks the figures are: lesson registers, or the AM/PM registration of each day. */
  level: "lesson" | "session";
  whole: boolean;
  total: Totals | null;
  previous: Totals | null;
  trend: { by: "day" | "week"; rows: { label: string; attendancePct: number | null }[] };
  groups: { by: "year group" | "class" | "tutor group"; rows: GroupRow[] };
  /** Students with the most marks absent (at least minAbsent). */
  mostAbsent: StudentRow[];
  minAbsent: number;
  late: LateRow[];
  minLates: number;
  /** Lesson level only: over the 30% absence limit, in `limitRange`. */
  overLimit: AbsenceLimitRow[];
  limitRange: DateRange;
  registers: RegisterSummary | null;
  /** Lesson level only: teachers with lessons without a register, most missing first. */
  missingByTeacher: RegisterCompletionRow[];
  /** Whether the copy holds attendance marks in the period at all, whoever may see them (D66). */
  copy: AttendanceCopy;
}

/**
 * The note for a period the copy has no attendance marks for, so an empty report is not read as
 * "nobody was absent" or "you may not see this".
 */
export function noCopyNote(copy: AttendanceCopy, span: string): string {
  const held = copy.from && copy.to ? `it has them from ${describeDays(copy.from, copy.from)} to ${describeDays(copy.to, copy.to)}` : "it has none yet";
  return `The app's copy of Bromcom has no attendance marks for ${span}: ${held}. That is why there are no attendance figures here, whoever opens the report.`;
}

export const LIMITS = { students: 15, groups: 40, teachers: 12, overLimit: 15, trendDays: 14 };

/** Runs one lookup; "no access" becomes null so one section never breaks the report. */
async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof NoAccessError) return null;
    throw e;
  }
}

type Row = { key: string | null; label: string | null; lessons?: number; sessions?: number; present: number; late: number; absent: number; attendancePct: number | null };
const totals = (r: Row): Totals => ({ marks: r.lessons ?? r.sessions ?? 0, present: r.present, late: r.late, absent: r.absent, attendancePct: r.attendancePct });
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

export async function attendanceReportData(db: Db, scope: Scope, f: { range: DateRange; today: string }): Promise<AttendanceReportData> {
  const week = isWeek(f.range);
  const countedTo = f.range.to < f.today ? f.range.to : f.today;
  const range = { from: f.range.from, to: countedTo < f.range.from ? f.range.from : countedTo };
  const prev = { from: addDays(range.from, -7), to: addDays(range.from, -1) };
  const whole = !!scope.all;
  const trendBy = days(range.from, range.to) <= LIMITS.trendDays ? "day" : "week";
  const minAbsent = week ? 3 : 1;
  const minLates = week ? 2 : 3;

  // Lesson registers where the period has them; otherwise the AM/PM registration, if the reader sees it.
  const lessonTotal = await safe(() => getAttendance(db, scope, { range, groupBy: "total" }));
  const sessionTotal = lessonTotal?.rows[0]?.lessons ? null : await safe(() => getSessionAttendance(db, scope, { range, groupBy: "total" }));
  const level = !lessonTotal?.rows[0]?.lessons && sessionTotal?.rows[0]?.sessions ? "session" : "lesson";
  const registers = await safe(() => registerSummary(db, scope, { range: f.range, today: f.today }));

  const sort = (rows: GroupRow[]) => rows.filter((r) => r.marks > 0).sort((a, b) => (a.attendancePct ?? 101) - (b.attendancePct ?? 101) || a.label.localeCompare(b.label, undefined, { numeric: true }));
  const students = (rows: Row[]) =>
    rows
      .filter((r) => r.absent >= minAbsent)
      .map((r) => ({ name: r.label ?? "Unknown", ...totals(r) }))
      .sort((a, b) => b.absent - a.absent || (a.attendancePct ?? 0) - (b.attendancePct ?? 0) || a.name.localeCompare(b.name));
  const trend = (rows: Row[]) => ({ by: trendBy, rows: rows.filter((r) => r.label).map((r) => ({ label: r.label as string, attendancePct: r.attendancePct })) }) as AttendanceReportData["trend"];
  const grouped = (now: Row[], before: Row[]) => {
    const was = new Map(before.map((r) => [r.key, r.attendancePct]));
    return sort(now.map((r) => ({ label: r.label ?? "Unknown", ...totals(r), previousPct: week ? (was.get(r.key) ?? null) : null })));
  };
  const copy = attendanceCopy(await dataCoverage(db), range.from, range.to);
  const base = { range: f.range, countedTo: range.to, week, whole, minAbsent, minLates, registers, copy };

  if (level === "session") {
    const by = whole ? "year_group" : "tutor_group";
    const [previous, over, groups, prevGroups, perStudent, late] = await Promise.all([
      week ? safe(() => getSessionAttendance(db, scope, { range: prev, groupBy: "total" })) : null,
      safe(() => getSessionAttendance(db, scope, { range, groupBy: trendBy })),
      safe(() => getSessionAttendance(db, scope, { range, groupBy: by })),
      week ? safe(() => getSessionAttendance(db, scope, { range: prev, groupBy: by })) : null,
      safe(() => getSessionAttendance(db, scope, { range, groupBy: "student" })),
      safe(() => getSessionLateStudents(db, scope, { range, minLates })),
    ]);
    return {
      ...base,
      level,
      total: totals(sessionTotal!.rows[0]),
      previous: previous?.rows[0] ? totals(previous.rows[0]) : null,
      trend: trend(over?.rows ?? []),
      groups: { by: whole ? "year group" : "tutor group", rows: grouped(groups?.rows ?? [], prevGroups?.rows ?? []) },
      mostAbsent: students(perStudent?.rows ?? []),
      late: late?.rows ?? [],
      overLimit: [],
      limitRange: range,
      missingByTeacher: [],
    };
  }

  const by = whole ? "year_group" : "class";
  // A week looks at the 30% rule over the school year so far; a longer period over itself.
  const limitRange = week ? { from: schoolYear(range.to).from, to: range.to } : range;
  const [previous, over, groups, prevGroups, perStudent, late, limit, completion] = await Promise.all([
    week ? safe(() => getAttendance(db, scope, { range: prev, groupBy: "total" })) : null,
    safe(() => getAttendance(db, scope, { range, groupBy: trendBy })),
    safe(() => getAttendance(db, scope, { range, groupBy: by })),
    week ? safe(() => getAttendance(db, scope, { range: prev, groupBy: by })) : null,
    safe(() => getAttendance(db, scope, { range, groupBy: "student" })),
    safe(() => getLateStudents(db, scope, { range, minLates })),
    safe(() => getAbsenceLimit(db, scope, { range: limitRange })),
    safe(() => getRegisterCompletion(db, scope, { range, today: f.today })),
  ]);
  return {
    ...base,
    level,
    total: lessonTotal?.rows[0] ? totals(lessonTotal.rows[0]) : null,
    previous: previous?.rows[0] ? totals(previous.rows[0]) : null,
    trend: trend(over?.rows ?? []),
    groups: { by: whole ? "year group" : "class", rows: grouped(groups?.rows ?? [], prevGroups?.rows ?? []) },
    mostAbsent: students(perStudent?.rows ?? []),
    late: late?.rows ?? [],
    overLimit: (limit?.rows ?? []).filter((r) => r.status === "over"),
    limitRange,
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
const one = (day: string) => describeDays(day, day);

export interface AttendanceContext {
  preparedBy: { name: string | null; email: string };
  /** What the reader can see, in a few words: "Whole school", "Tamar Bolkvadze: 4 classes". */
  covers: string;
  today: string;
  now: Date;
  asOf: string;
}

/** The title of the report: "Attendance, week of 2 Nov to 8 Nov 2026", "Attendance, school year 2025/26". */
export function attendanceTitle(range: DateRange, today: string): string {
  if (isWeek(range)) return `Attendance, week of ${describeDays(range.from, range.to)}`;
  const name = periodName(range, today);
  return `Attendance, ${name ? name.charAt(0).toLowerCase() + name.slice(1) : describeDays(range.from, range.to)}`;
}

/** The report as a PDF document: pure, so it can be tested without rendering. */
export function attendanceReportDocument(d: AttendanceReportData, ctx: AttendanceContext): TDocumentDefinitions {
  const t = d.total;
  const lesson = d.level === "lesson";
  const unit = lesson ? "lesson" : "session";
  const Marks = lesson ? "Lesson marks" : "Sessions";
  const marked = t?.marks ?? 0;
  const running = d.countedTo < d.range.to;
  const span = d.week ? "this week" : "this period";
  const none = lesson ? `No lesson marks in ${span}.` : `No registration marks in ${span}.`;
  const delta = change(t?.attendancePct ?? null, d.previous?.attendancePct ?? null);
  const reg = d.registers;
  const lessonsThin = lesson && !!reg && reg.lessons > 0 && share(reg.withRegister, reg.lessons) < REGISTER_WARN_PCT;
  const sessionsThin = !lesson && !!reg?.sessionsExpected && share(reg.sessionMarks ?? 0, reg.sessionsExpected) < REGISTER_WARN_PCT;
  const missing = lesson && reg ? reg.lessons - reg.withRegister : null;

  const head: ReportTile[] = [
    {
      label: lesson ? "Lesson attendance" : "Registration attendance",
      value: marked > 0 ? pct(t!.attendancePct) : null,
      note: marked === 0 ? none : !d.week ? "Present or late, of the marks that count" : delta ? `${delta} points on the week before (${pct(d.previous!.attendancePct)})` : "No marks in the week before to compare",
      tone: marked > 0 && !lessonsThin && !sessionsThin ? attendanceTone(t!.attendancePct) : "neutral",
    },
    { label: lesson ? "Lesson marks" : "AM/PM sessions", value: marked > 0 ? count(marked) : null, note: marked > 0 ? `${count(t!.absent)} absent, ${count(t!.late)} late` : none, tone: "neutral" },
    d.week
      ? { label: `Absent from ${d.minAbsent}+ ${unit}s`, value: count(d.mostAbsent.length), note: "Students, this week", tone: d.mostAbsent.length ? "warn" : "good" }
      : { label: `Late ${d.minLates}+ times`, value: count(d.late.length), note: "Students, this period", tone: d.late.length ? "warn" : "good" },
  ];
  if (lesson)
    head.push(
      { label: "Over the 30% limit", value: count(d.overLimit.length), note: `Student and class, ${d.week ? "since 1 September" : "this period"}`, tone: d.overLimit.length ? "bad" : "good" },
      {
        label: "Lessons without a register",
        value: missing === null ? null : count(missing),
        note: reg ? `of ${plural(reg.lessons, "timetabled lesson")}, up to ${one(reg.to)}` : "No timetabled lessons counted",
        tone: missing ? "warn" : missing === 0 ? "good" : "neutral",
      },
    );

  const content: Content[] = [tiles(head)];
  const noCopy = marked === 0 && !d.copy.has;
  if (noCopy) content.push(callout(noCopyNote(d.copy, span)));
  if (!lesson)
    content.push(
      callout(
        `The app's copy has no lesson registers for ${span}, so every figure here is the AM/PM registration of each school day: two sessions a day for each student, not lessons. ` +
          "Year groups and tutor groups are the ones students are in now.",
      ),
    );
  if (lessonsThin)
    content.push(
      callout(
        `Registers are incomplete in Bromcom: ${share(reg!.withRegister, reg!.lessons)}% of the timetabled lessons in ${span} (${count(reg!.withRegister)} of ${count(reg!.lessons)}) have a register. ` +
          "Every attendance figure below covers only lessons with a register, and a lesson without one is not counted as an absence.",
      ),
    );
  if (sessionsThin)
    content.push(callout(`Registration is incomplete in Bromcom: ${share(reg!.sessionMarks ?? 0, reg!.sessionsExpected!)}% of the expected AM/PM sessions in ${span} have a mark. The figures cover only sessions with a mark.`));
  if (running) content.push(small(`${d.week ? "This week" : "This period"} is still running: figures are up to ${one(d.countedTo)}.`));

  if (d.trend.rows.length >= 2) {
    const daily = d.trend.by === "day";
    const svg = daily
      ? chartSvg({ chart: "bar", x: "Day", y: ["Attendance %"], rows: d.trend.rows.map((r) => ({ Day: weekday(r.label), "Attendance %": r.attendancePct })) }, CONTENT_WIDTH, 130)
      : chartSvg({ chart: "line", x: "week", y: ["attendancePct"], rows: d.trend.rows.map((r) => ({ week: r.label, attendancePct: r.attendancePct })) }, CONTENT_WIDTH, 150);
    if (svg) {
      content.push(heading("trend", daily ? "Attendance by day" : "Attendance by week", `% of ${lesson ? "lesson marks" : "AM/PM sessions"} present or late${daily ? "" : "; weeks start on Monday"}`));
      content.push(follow("trend", { stack: [{ svg, width: CONTENT_WIDTH }], unbreakable: true }));
    }
  }

  const groupName = d.groups.by.charAt(0).toUpperCase() + d.groups.by.slice(1);
  const groupMany = d.groups.by === "class" ? "classes" : `${d.groups.by}s`;
  content.push(heading("groups", `Attendance by ${d.groups.by}`, d.groups.rows.length ? `lowest first${d.week ? "; change is in percentage points on the week before" : ""}` : ""));
  if (d.groups.rows.length) {
    const shown = d.groups.rows.slice(0, LIMITS.groups);
    const columns = [groupName, Marks, "Present", "Late", "Absent", "Attendance %", ...(d.week ? ["Week before %", "Change"] : [])];
    content.push(
      follow(
        "groups",
        dataGrid(
          columns,
          shown.map((r) => ({ [groupName]: r.label, [Marks]: r.marks, Present: r.present, Late: r.late, Absent: r.absent, "Attendance %": r.attendancePct, "Week before %": r.previousPct, Change: change(r.attendancePct, r.previousPct) })),
        ),
      ),
    );
    if (d.groups.rows.length > shown.length) content.push(small(`The ${shown.length} lowest of ${count(d.groups.rows.length)} ${groupMany} are shown; ask the assistant for the rest.`));
  } else content.push(follow("groups", quiet(none)));

  const absentTitle = d.week ? `Absent from ${d.minAbsent} or more ${unit}s` : `Most ${unit}s missed`;
  content.push(heading("absent", absentTitle, d.mostAbsent.length ? `${d.week ? plural(d.mostAbsent.length, "student") : `${plural(d.mostAbsent.length, "student")} with an absence`}, most missed first` : ""));
  if (d.mostAbsent.length) {
    const shown = d.mostAbsent.slice(0, LIMITS.students);
    content.push(follow("absent", dataGrid(["Student", "Absent", "Late", Marks, "Attendance %"], shown.map((r) => ({ Student: r.name, Absent: r.absent, Late: r.late, [Marks]: r.marks, "Attendance %": r.attendancePct })))));
    if (d.mostAbsent.length > shown.length) content.push(small(`Showing the first ${shown.length} of ${count(d.mostAbsent.length)}; ask the assistant for the full list.`));
  } else content.push(follow("absent", quiet(marked > 0 ? (d.week ? `Nobody was marked absent from ${d.minAbsent} or more ${unit}s.` : "Nobody was marked absent.") : none)));

  content.push(heading("late", `Late ${d.minLates} or more times`, d.late.length ? `${plural(d.late.length, "student")}, most often first` : ""));
  if (d.late.length) {
    const shown = d.late.slice(0, LIMITS.students);
    content.push(follow("late", dataGrid(["Student", "Times late"], shown.map((r) => ({ Student: r.studentName ?? "Unknown", "Times late": r.lates })))));
    if (d.late.length > shown.length) content.push(small(`Showing the first ${shown.length} of ${count(d.late.length)}; ask the assistant for the full list.`));
  } else content.push(follow("late", quiet(marked > 0 ? `Nobody was late ${d.minLates} or more times.` : none)));

  if (lesson) {
    content.push(heading("limit", "Over the 30% absence limit", d.overLimit.length ? `${plural(d.overLimit.length, "student and class", "students and classes")}, ${describeDays(d.limitRange.from, d.limitRange.to)}, highest first` : ""));
    if (d.overLimit.length) {
      const shown = d.overLimit.slice(0, LIMITS.overLimit);
      content.push(follow("limit", dataGrid(["Student", "Class", "Absent", "Lesson marks", "Absence %"], shown.map((r) => ({ Student: r.studentName ?? "Unknown", Class: r.className ?? "", Absent: r.absent, "Lesson marks": r.lessons, "Absence %": r.absencePct })))));
      if (d.overLimit.length > shown.length) content.push(small(`Showing the first ${shown.length} of ${count(d.overLimit.length)}; ask the assistant for the full list.`));
    } else content.push(follow("limit", quiet(`Nobody is over the limit (${describeDays(d.limitRange.from, d.limitRange.to)}).`)));

    content.push(heading("registers", "Lessons without a register, by teacher", d.missingByTeacher.length ? "most missing first" : ""));
    if (d.missingByTeacher.length) {
      const shown = d.missingByTeacher.slice(0, LIMITS.teachers);
      content.push(follow("registers", dataGrid(["Teacher", "Lessons", "Without a register", "Completed %"], shown.map((r) => ({ Teacher: r.teacherName ?? "No teacher on the timetable", Lessons: r.lessons, "Without a register": r.missing, "Completed %": r.completionPct })))));
      if (d.missingByTeacher.length > shown.length) content.push(small(`Showing the first ${shown.length} of ${plural(d.missingByTeacher.length, "teacher")}; ask the assistant for the full list.`));
    } else content.push(follow("registers", quiet(reg ? "Every lesson so far has a register." : "No timetabled lessons counted.")));
  }

  content.push(small(`This report shows what ${ctx.preparedBy.name ?? ctx.preparedBy.email} may see in the app. Figures come from the app's copy of Bromcom at the time above; later changes in Bromcom are not in this file.`));

  const by = ctx.preparedBy.name ? `${ctx.preparedBy.name} (${ctx.preparedBy.email})` : ctx.preparedBy.email;
  return reportDocument({
    kind: d.week ? "Weekly attendance" : "Attendance report",
    title: attendanceTitle(d.range, ctx.today),
    subtitle: ctx.covers,
    meta: [
      d.week ? ["Compared with", `Week of ${describeDays(addDays(d.range.from, -7), addDays(d.range.from, -1))}`] : ["Period", describeDays(d.range.from, d.range.to)],
      ["Marks used", noCopy ? "None: the copy has no attendance marks for this period" : lesson ? "Lesson registers" : "AM/PM registration (no lesson registers in this period)"],
      ["Prepared", `${dateTime(ctx.now)} (Tbilisi time) by ${by}`],
      ["Data as of", ctx.asOf],
    ],
    content,
  });
}
