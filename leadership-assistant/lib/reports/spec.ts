/**
 * What a fixed-layout report is about (DECISIONS.md D64): which report, and which student and
 * period or which week. The spec travels in the download link, so everything here checks untrusted
 * input. Kept apart from the code that makes the files, so the assistant's tools can use it.
 */
import { checkPeriod, FIRST_SCHOOL_YEAR, isDay, schoolYearOf, weekOf } from "@/lib/ai/period";
import type { ScopeInfo } from "@/lib/auth/scope";
import { BadInputError } from "@/lib/data/types";

export type ReportSpec = { kind: "student_brief"; studentId: string; from: string; to: string } | { kind: "weekly_attendance"; week: string };

export const REPORT_KINDS = ["student_brief", "weekly_attendance"] as const;
export const REPORT_NAMES: Record<ReportSpec["kind"], string> = { student_brief: "Student brief", weekly_attendance: "Weekly attendance report" };

const ID = /^[A-Za-z0-9_-]{1,40}$/;

/**
 * A spec from untrusted input (a link's query string or the assistant's tool call), checked and
 * put in its one true form: a week becomes its Monday, a period that runs past today ends today.
 * Throws BadInputError with a sentence the user can act on.
 */
export function checkSpec(input: { kind?: unknown; studentId?: unknown; from?: unknown; to?: unknown; week?: unknown }, today: string): ReportSpec {
  if (input.kind === "student_brief") {
    if (typeof input.studentId !== "string" || !ID.test(input.studentId)) throw new BadInputError("Choose a student for the brief.");
    const from = typeof input.from === "string" && input.from ? input.from : `${schoolYearOf(today)}-09-01`;
    let to = typeof input.to === "string" && input.to ? input.to : today;
    if (!isDay(from) || !isDay(to)) throw new BadInputError("Dates must be yyyy-mm-dd.");
    if (to > today) to = today;
    if (from > to) throw new BadInputError("The period starts after it ends, or has not started yet.");
    const why = checkPeriod({ kind: "range", from, to }, today);
    if (why) throw new BadInputError(`${why}.`);
    return { kind: "student_brief", studentId: input.studentId, from, to };
  }
  if (input.kind === "weekly_attendance") {
    const day = typeof input.week === "string" && input.week ? input.week : today;
    if (!isDay(day)) throw new BadInputError("The week must be a date, yyyy-mm-dd.");
    const week = weekOf(day).from;
    if (week > today) throw new BadInputError("That week has not started yet.");
    if (week < `${FIRST_SCHOOL_YEAR}-08-25`) throw new BadInputError(`Reports start in September ${FIRST_SCHOOL_YEAR} at the earliest.`);
    return { kind: "weekly_attendance", week };
  }
  throw new BadInputError("Unknown report.");
}

/** The download link for a report. */
export function reportHref(spec: ReportSpec): string {
  const q = new URLSearchParams(spec.kind === "student_brief" ? { kind: spec.kind, student: spec.studentId, from: spec.from, to: spec.to } : { kind: spec.kind, week: spec.week });
  return `/api/reports/pdf?${q}`;
}

/** The spec in a download link's query string. */
export function specFromQuery(q: URLSearchParams, today: string): ReportSpec {
  return checkSpec({ kind: q.get("kind"), studentId: q.get("student"), from: q.get("from"), to: q.get("to"), week: q.get("week") }, today);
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
