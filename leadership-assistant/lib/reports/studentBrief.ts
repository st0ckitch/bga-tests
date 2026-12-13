/**
 * Student brief (DECISIONS.md D64): one student on one page for a parent meeting or a pastoral
 * review. Attendance, marks and behaviour for a period, with the school's rules that fired. Every
 * number comes from the data layer with the reader's scope, so the brief holds exactly what the
 * same person would get from the assistant. The SEN register is left out: a brief is printed and
 * handed round, and SEN stays in the app.
 */
import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import type { Db } from "@/db";
import { describeDays } from "@/lib/ai/period";
import {
  getAbsenceLimit,
  getAttendance,
  getSessionAttendance,
  getStudentProfile,
  NoAccessError,
  registersThin,
  registerSummary,
  share,
  type AbsenceLimitRow,
  type AttendanceRow,
  type BehaviourEventRow,
  type BehaviourRow,
  type DateRange,
  type RegisterSummary,
  type ResultRow,
  type Scope,
  type SessionRow,
} from "@/lib/data";
import { attendanceCopy, dataCoverage, type AttendanceCopy } from "@/lib/data/coverage";
import { chartSvg } from "@/lib/pdf/chart";
import { dataGrid } from "@/lib/pdf/table";
import { CONTENT_WIDTH } from "@/lib/pdf/text";
import { noCopyNote } from "./attendanceReport";
import { bullets, callout, count, dateTime, follow, heading, pct, plural, quiet, reportDocument, small, tiles, type ReportTile, type Tone } from "./layout";

export interface StudentBriefData {
  student: { id: string; name: string; yearGroup: string | null; tutorGroup: string | null };
  range: DateRange;
  attendance: AttendanceRow | null;
  byClass: AttendanceRow[];
  weekly: { week: string; attendancePct: number | null }[];
  /** AM/PM registration, for readers who see the student's daily record (tutor, section, leadership); null otherwise. */
  session: SessionRow | null;
  /** Classes where the student is at or near the 30% absence limit. */
  absenceLimit: AbsenceLimitRow[];
  results: ResultRow[];
  behaviour: BehaviourRow | null;
  events: BehaviourEventRow[];
  /** How complete the registers are in the period, within the reader's access (D60). */
  registers: RegisterSummary | null;
  /** Whether the copy holds attendance marks in the period at all, whoever may see them (D66). */
  copy: AttendanceCopy;
}

/** Limits that keep the brief to about one page. */
export const BRIEF_MAX = { classes: 14, results: 16, events: 5, comment: 160 };

/** Everything the brief shows. Throws NoAccessError when the reader may not see the student. */
export async function studentBriefData(db: Db, scope: Scope, f: { studentId: string; range: DateRange; today: string }): Promise<StudentBriefData> {
  const profile = (await getStudentProfile(db, scope, { studentId: f.studentId, range: f.range })).rows[0];
  const [weekly, limit, session, registers] = await Promise.all([
    getAttendance(db, scope, { range: f.range, studentId: f.studentId, groupBy: "week" }),
    getAbsenceLimit(db, scope, { range: f.range, studentId: f.studentId }),
    getSessionAttendance(db, scope, { range: f.range, studentId: f.studentId, groupBy: "total" }).catch((e) => {
      if (e instanceof NoAccessError) return null;
      throw e;
    }),
    registerSummary(db, scope, { range: f.range, today: f.today }),
  ]);
  return {
    student: profile.student,
    range: f.range,
    attendance: profile.attendance,
    byClass: profile.attendanceByClass,
    weekly: weekly.rows.filter((r) => r.label).map((r) => ({ week: r.label as string, attendancePct: r.attendancePct })),
    session: session?.rows[0] ?? null,
    absenceLimit: limit.rows,
    results: profile.results,
    behaviour: profile.behaviour,
    events: profile.recentEvents,
    registers,
    copy: attendanceCopy(await dataCoverage(db), f.range.from, f.range.to),
  };
}

const attendanceTone = (v: number | null): Tone => (v === null ? "neutral" : v >= 95 ? "good" : v >= 90 ? "neutral" : v >= 85 ? "warn" : "bad");

/** The school's rules that fired for this student in the period, in plain words. */
export function briefFlags(d: StudentBriefData): string[] {
  const out: string[] = [];
  for (const r of d.absenceLimit)
    out.push(`${r.status === "over" ? "Over" : "Close to"} the 30% absence limit in ${r.className ?? "a class"}: absent from ${r.absent} of ${plural(r.lessons, "marked lesson")} (${r.absencePct.toFixed(1)}%).`);
  const lates = d.attendance?.late ?? 0;
  if (lates >= 3) out.push(`Late to ${plural(lates, "lesson")}.`);
  const negative = d.behaviour?.negative ?? 0;
  if (negative >= 3) out.push(`${plural(negative, "negative behaviour event")}.`);
  const us = d.results.filter((r) => r.grade?.trim().toUpperCase() === "U");
  if (us.length) out.push(`A U grade on ${us.slice(0, 4).map((r) => `${r.assessmentName}${r.subjectName ? ` (${r.subjectName})` : ""}`).join(", ")}${us.length > 4 ? ` and ${us.length - 4} more` : ""}.`);
  return out;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export interface BriefContext {
  preparedBy: { name: string | null; email: string };
  now: Date;
  /** "attendance 7 Dec, 10:31 · behaviour 7 Dec, 09:02 · marks 7 Dec, 08:15". */
  asOf: string;
}

/** The brief as a PDF document: pure, so it can be tested without rendering. */
export function studentBriefDocument(d: StudentBriefData, ctx: BriefContext): TDocumentDefinitions {
  const a = d.attendance;
  const b = d.behaviour;
  const marked = a?.lessons ?? 0;
  // A period with no lesson registers (BGA before September 2026): the headline is the AM/PM registration instead.
  const daily = marked === 0 && d.session && d.session.sessions > 0 ? d.session : null;
  const none = "No lesson marks in this period";
  const head: ReportTile[] = daily
    ? [
        {
          label: "Registration attendance",
          value: pct(daily.attendancePct),
          note: `${plural(daily.sessions, "AM/PM session")}: ${count(daily.present)} present, ${count(daily.late)} late, ${count(daily.absent)} absent`,
          tone: attendanceTone(daily.attendancePct),
        },
        { label: "Sessions missed", value: count(daily.absent), note: `${pct(daily.absencePct) ?? "0.0%"} of AM/PM sessions`, tone: "neutral" },
        { label: "Late to registration", value: count(daily.late), note: "Counted as present", tone: daily.late >= 3 ? "warn" : "neutral" },
      ]
    : [
        {
          label: "Lesson attendance",
          value: marked > 0 ? pct(a!.attendancePct) : null,
          note: marked > 0 ? `${plural(marked, "marked lesson")}: ${count(a!.present)} present, ${count(a!.late)} late, ${count(a!.absent)} absent` : none,
          tone: marked > 0 ? attendanceTone(a!.attendancePct) : "neutral",
        },
        { label: "Lessons missed", value: marked > 0 ? count(a!.absent) : null, note: marked > 0 ? `${pct(a!.absencePct) ?? "0.0%"} of marked lessons` : none, tone: "neutral" },
        { label: "Late to lessons", value: marked > 0 ? count(a!.late) : null, note: marked > 0 ? "Counted as present" : none, tone: (a?.late ?? 0) >= 3 ? "warn" : "neutral" },
      ];
  head.push({
    label: "Behaviour events",
    value: count(b?.events ?? 0),
    note: `${count(b?.positive ?? 0)} positive, ${count(b?.negative ?? 0)} negative${b && b.points ? `, ${count(b.points)} points` : ""}`,
    tone: (b?.negative ?? 0) >= 3 ? "warn" : "neutral",
  });

  const content: Content[] = [tiles(head)];
  if (marked === 0 && !daily && !d.copy.has) content.push(callout(noCopyNote(d.copy, "this period")));
  if (daily) content.push(callout("The app's copy has no lesson registers for this period, so attendance here is the AM/PM registration of each school day: two sessions a day, not lessons."));

  if (d.registers && registersThin(d.registers) && d.registers.lessons > 0)
    content.push(
      callout(
        `Registers are incomplete in Bromcom: ${share(d.registers.withRegister, d.registers.lessons)}% of the timetabled lessons you can see in this period have a register. ` +
          "The attendance figures cover only lessons with a register, and a lesson without one is not counted as an absence.",
      ),
    );

  const flags = briefFlags(d);
  content.push(heading("flags", "Points to note", "the school's rules that apply in this period"));
  content.push(follow("flags", flags.length ? bullets(flags) : quiet("None: no class at or near the 30% absence limit, fewer than 3 lates and negative behaviour events, and no U grade.")));

  content.push(heading("att", "Attendance by class", marked > 0 ? `${plural(marked, "marked lesson")}, lowest attendance first` : ""));
  if (d.byClass.length) {
    const sorted = [...d.byClass].sort((x, y) => (x.attendancePct ?? 101) - (y.attendancePct ?? 101));
    const shown = sorted.slice(0, BRIEF_MAX.classes);
    content.push(follow("att", dataGrid(["Class", "Lessons", "Present", "Late", "Absent", "Attendance %"], shown.map((r) => ({ Class: r.label ?? "Unknown", Lessons: r.lessons, Present: r.present, Late: r.late, Absent: r.absent, "Attendance %": r.attendancePct })))));
    if (sorted.length > shown.length) content.push(small(`${plural(sorted.length - shown.length, "more class", "more classes")} with higher attendance are in the app.`));
  } else content.push(follow("att", quiet("No lesson marks for this student in this period.")));
  if (d.session && d.session.sessions > 0 && !daily)
    content.push(small(`AM/PM registration (a separate record from lesson marks): ${pct(d.session.attendancePct)} over ${plural(d.session.sessions, "session")}, ${count(d.session.absent)} absent, ${count(d.session.late)} late.`));

  if (d.weekly.length >= 3) {
    const svg = chartSvg({ chart: "line", x: "week", y: ["attendancePct"], rows: d.weekly }, CONTENT_WIDTH, 120);
    if (svg) {
      content.push(heading("weeks", "Attendance by week", "% of marked lessons present or late"));
      content.push(follow("weeks", { stack: [{ svg, width: CONTENT_WIDTH }], unbreakable: true }));
    }
  }

  content.push(heading("marks", "Marks", d.results.length ? `${plural(d.results.length, "result")} in the app's copy, by subject` : ""));
  if (d.results.length) {
    const sorted = [...d.results].sort((x, y) => (x.subjectName ?? "~").localeCompare(y.subjectName ?? "~") || (x.semester ?? "").localeCompare(y.semester ?? "") || x.assessmentName.localeCompare(y.assessmentName, undefined, { numeric: true }));
    const shown = sorted.slice(0, BRIEF_MAX.results);
    content.push(follow("marks", dataGrid(["Subject", "Assessment", "Semester", "Grade", "Scale"], shown.map((r) => ({ Subject: r.subjectName ?? r.className ?? "", Assessment: r.assessmentName, Semester: r.semester ?? "", Grade: r.grade ?? "", Scale: r.gradeSetName ?? "" })))));
    content.push(small(sorted.length > shown.length ? `Showing ${shown.length} of ${count(sorted.length)} results; the rest are in the app. Grades on different scales are not comparable.` : "Marks are not limited to the period. Grades on different scales are not comparable."));
  } else content.push(follow("marks", quiet("No marks for this student in the app's copy.")));

  const events = d.events.slice(0, BRIEF_MAX.events);
  content.push(heading("beh", "Latest behaviour events", b && b.events > events.length ? `the latest ${events.length} of ${count(b.events)}` : ""));
  if (events.length)
    content.push(
      follow(
        "beh",
        dataGrid(["Date", "Event", "Kind", "Class", "Recorded by", "Comment"], events.map((e) => ({ Date: e.eventDate, Event: e.typeName, Kind: e.category, Class: e.className ?? "", "Recorded by": e.staffName ?? "", Comment: clip(e.comment ?? "", BRIEF_MAX.comment) }))),
      ),
    );
  else content.push(follow("beh", quiet("No behaviour events in this period.")));

  content.push(small(`This brief shows what ${ctx.preparedBy.name ?? ctx.preparedBy.email} may see in the app. Figures come from the app's copy of Bromcom at the time above; later changes in Bromcom are not in this file.`));

  const by = ctx.preparedBy.name ? `${ctx.preparedBy.name} (${ctx.preparedBy.email})` : ctx.preparedBy.email;
  return reportDocument({
    kind: "Student brief",
    title: d.student.name,
    subtitle: [d.student.yearGroup, d.student.tutorGroup ? `Tutor group ${d.student.tutorGroup}` : null].filter(Boolean).join("  ·  ") || undefined,
    meta: [
      ["Period", describeDays(d.range.from, d.range.to)],
      ["Prepared", `${dateTime(ctx.now)} (Tbilisi time) by ${by}`],
      ["Data as of", ctx.asOf],
    ],
    content,
  });
}
