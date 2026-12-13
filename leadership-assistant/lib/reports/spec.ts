/**
 * What a fixed-layout report is about (DECISIONS.md D64): which report, and which student and
 * period or which week. The spec travels in the download link, so everything here checks untrusted
 * input. Kept apart from the code that makes the files, so the assistant's tools can use it.
 */
import { checkPeriod, describeDays, FIRST_SCHOOL_YEAR, isDay, schoolYearLabel, schoolYearOf, weekOf } from "@/lib/ai/period";
import type { ScopeInfo } from "@/lib/auth/scope";
import { BadInputError } from "@/lib/data/types";

export type ReportSpec = { kind: "student_brief"; studentId: string; from: string; to: string } | { kind: "attendance"; from: string; to: string };

export const REPORT_KINDS = ["student_brief", "attendance"] as const;
export const REPORT_NAMES: Record<ReportSpec["kind"], string> = { student_brief: "Student brief", attendance: "Attendance report" };

const ID = /^[A-Za-z0-9_-]{1,40}$/;
/** The longest period an attendance report covers: a school year. */
const MAX_DAYS = 366;

const shift = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** True for a Monday-to-Sunday week: the attendance report then compares it with the week before. */
export function isWeek(r: { from: string; to: string }): boolean {
  return new Date(`${r.from}T12:00:00Z`).getUTCDay() === 1 && shift(r.from, 6) === r.to;
}

/**
 * The two halves of a school year, for the period pickers. The app's copy holds no semester dates,
 * so these are fixed: semester 1 is 1 September to 31 December and semester 2 is 1 January to
 * 30 June (DECISIONS.md D65). "Choose dates" covers any other split.
 */
export function semesters(startYear: number): { label: string; from: string; to: string }[] {
  const y = schoolYearLabel(startYear);
  return [
    { label: `Semester 1 ${y}`, from: `${startYear}-09-01`, to: `${startYear}-12-31` },
    { label: `Semester 2 ${y}`, from: `${startYear + 1}-01-01`, to: `${startYear + 1}-06-30` },
  ];
}

/** "School year 2025/26" or "Semester 1 2025/26" when the dates are exactly that; null for any other period. */
export function periodName(r: { from: string; to: string }, _today?: string): string | null {
  const start = schoolYearOf(r.from);
  if (r.from === `${start}-09-01` && r.to === `${start + 1}-08-31`) return `School year ${schoolYearLabel(start)}`;
  return semesters(start).find((s) => s.from === r.from && s.to === r.to)?.label ?? null;
}

/**
 * A spec from untrusted input (a link's query string or the assistant's tool call), checked and
 * put in its one form. A student brief never runs past today. An attendance report keeps the dates
 * of its period (so a week stays a week and a school year keeps its name) and is counted up to
 * today when made. Throws BadInputError with a sentence the user can act on.
 */
export function checkSpec(input: { kind?: unknown; studentId?: unknown; from?: unknown; to?: unknown; week?: unknown }, today: string): ReportSpec {
  const text = (v: unknown) => (typeof v === "string" && v ? v : null);
  if (input.kind === "student_brief") {
    if (typeof input.studentId !== "string" || !ID.test(input.studentId)) throw new BadInputError("Choose a student for the brief.");
    const from = text(input.from) ?? `${schoolYearOf(today)}-09-01`;
    let to = text(input.to) ?? today;
    if (!isDay(from) || !isDay(to)) throw new BadInputError("Dates must be yyyy-mm-dd.");
    if (to > today) to = today;
    if (from > to) throw new BadInputError("The period starts after it ends, or has not started yet.");
    const why = checkPeriod({ kind: "range", from, to }, today);
    if (why) throw new BadInputError(`${why}.`);
    return { kind: "student_brief", studentId: input.studentId, from, to };
  }
  // "weekly_attendance" with any day of the week is the form of links made before D65.
  if (input.kind === "attendance" || input.kind === "weekly_attendance") {
    let from = text(input.from);
    let to = text(input.to);
    const day = text(input.week) ?? (from && to ? null : (from ?? to ?? today));
    if (day !== null) {
      if (!isDay(day)) throw new BadInputError("The week must be a date, yyyy-mm-dd.");
      const w = weekOf(day);
      from = w.from;
      to = w.to;
    }
    if (!from || !to || !isDay(from) || !isDay(to)) throw new BadInputError("Dates must be yyyy-mm-dd.");
    if (from > to) throw new BadInputError("The period starts after it ends.");
    if (from > today) throw new BadInputError("That period has not started yet.");
    if (from < `${FIRST_SCHOOL_YEAR}-08-25`) throw new BadInputError(`Reports start in September ${FIRST_SCHOOL_YEAR} at the earliest.`);
    if (to > `${schoolYearOf(today) + 1}-08-31`) throw new BadInputError("The period ends after the current school year.");
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > MAX_DAYS) throw new BadInputError("An attendance report covers one school year at most. Choose a shorter period.");
    return { kind: "attendance", from, to };
  }
  throw new BadInputError("Unknown report.");
}

/** The download link for a report. */
export function reportHref(spec: ReportSpec): string {
  const q = new URLSearchParams(spec.kind === "student_brief" ? { kind: spec.kind, student: spec.studentId, from: spec.from, to: spec.to } : { kind: spec.kind, from: spec.from, to: spec.to });
  return `/api/reports/pdf?${q}`;
}

/** The spec in a download link's query string. */
export function specFromQuery(q: URLSearchParams, today: string): ReportSpec {
  return checkSpec({ kind: q.get("kind"), studentId: q.get("student"), from: q.get("from"), to: q.get("to"), week: q.get("week") }, today);
}

/** What an attendance report covers, in words: "Week of 2 Nov to 8 Nov 2026", "School year 2025/26 (1 Sept 2025 to 31 Aug 2026)". */
export function describeAttendancePeriod(r: { from: string; to: string }): string {
  const days = describeDays(r.from, r.to);
  if (isWeek(r)) return `Week of ${days}`;
  const name = periodName(r);
  return name ? `${name} (${days})` : days;
}

/** The reader's access in a few words, for the report's subtitle. */
export function coversText(info: ScopeInfo): string {
  if (info.scope.all) return "Whole school";
  const parts: string[] = [];
  if (info.yearGroups.length) parts.push(info.yearGroups.map((y) => y.name).join(", "));
  if (info.subjects.length) parts.push(`${info.subjects.map((s) => s.name).join(", ")} department`);
  if (info.tutorGroups.length) parts.push(`tutor group ${info.tutorGroups.map((t) => t.name).join(", ")}`);
  if (info.classes.length) parts.push(`${info.classes.length} ${info.classes.length === 1 ? "class" : "classes"}`);
  const who = info.staffName ? `${info.staffName}: ` : "";
  return parts.length ? `${who}${parts.join("; ")}` : `${who}no classes`;
}
