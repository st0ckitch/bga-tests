/**
 * Fixed-layout PDF reports (DECISIONS.md D64): a student brief and an attendance report for a week or any longer period.
 * A report is described by a small spec (which report, which student or week), carried in the
 * download link. The file is made on the server when the link is opened, with the scope of the
 * person opening it, so a link passed to a colleague shows only what that colleague may see.
 * Each download is written to the audit log (outcome "exported") and shares the hourly limit of
 * chat PDFs (lib/pdf/export.ts).
 */
import { and, eq, gte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { auditLog } from "@/db/schema";
import { describeDays } from "@/lib/ai/period";
import { AREA_LABELS } from "@/lib/ai/freshness";
import type { CurrentUser } from "@/lib/auth/current";
import type { ScopeInfo } from "@/lib/auth/scope";
import { freshnessOverview, type RefreshArea } from "@/lib/bromcom/refresh";
import { NoAccessError, type DateRange } from "@/lib/data";
import { normalizeName } from "@/lib/data/translit";
import { renderPdf } from "@/lib/pdf/chatPdf";
import { EXPORTS_PER_HOUR } from "@/lib/pdf/export";
import { formatTbilisi } from "@/lib/ui/format";
import { coversText, describeAttendancePeriod, isWeek, REPORT_NAMES, type ReportSpec } from "./spec";
import { studentBriefData, studentBriefDocument } from "./studentBrief";
import { attendanceReportData, attendanceReportDocument } from "./attendanceReport";

export * from "./spec";

async function asOfLine(db: Db, areas: RefreshArea[]): Promise<string> {
  const o = await freshnessOverview(db);
  return [...areas.map((a) => `${AREA_LABELS[a]} ${formatTbilisi(o.areas[a])}`), `people and classes ${formatTbilisi(o.full)}`].join("  ·  ");
}

const slug = (s: string) =>
  normalizeName(s)
    .replace(/[\s-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/, "");

export interface BuiltReport {
  /** What the audit log says was downloaded. */
  title: string;
  filename: string;
  pdf: Buffer;
}

/** Makes the report for this reader. NoAccessError when they may not see the student. */
export async function buildReport(db: Db, user: Pick<CurrentUser, "email" | "name">, info: ScopeInfo, spec: ReportSpec, today: string, now = new Date()): Promise<BuiltReport> {
  const preparedBy = { name: info.staffName ?? user.name, email: user.email };
  if (spec.kind === "student_brief") {
    const range: DateRange = { from: spec.from, to: spec.to };
    const data = await studentBriefData(db, info.scope, { studentId: spec.studentId, range, today });
    const doc = studentBriefDocument(data, { preparedBy, now, asOf: await asOfLine(db, ["attendance", "behaviour", "assessment"]) });
    return {
      title: `Student brief: ${data.student.name}, ${describeDays(range.from, range.to)}`,
      filename: `bga-student-brief-${slug(data.student.name) || "student"}-${spec.to}.pdf`,
      pdf: await renderPdf(doc),
    };
  }
  const range: DateRange = { from: spec.from, to: spec.to };
  const data = await attendanceReportData(db, info.scope, { range, today });
  const doc = attendanceReportDocument(data, { preparedBy, covers: coversText(info), today, now, asOf: await asOfLine(db, ["attendance"]) });
  return {
    title: `Attendance report: ${describeAttendancePeriod(range)} (${coversText(info)}; ${data.level === "lesson" ? "lesson registers" : "AM/PM registration"})`,
    filename: isWeek(range) ? `bga-weekly-attendance-${spec.from}.pdf` : `bga-attendance-${spec.from}-to-${spec.to}.pdf`,
    pdf: await renderPdf(doc),
  };
}

export type ReportResult = { ok: true; filename: string; pdf: Buffer } | { ok: false; status: 403 | 429; error: string };

/** A download: the hourly limit, the file, and a line in the audit log. */
export async function exportReport(db: Db, user: Pick<CurrentUser, "email" | "name" | "viewAs">, info: ScopeInfo, spec: ReportSpec, today: string, now = new Date()): Promise<ReportResult> {
  const [{ n }] = (await db
    .select({ n: sql<number>`count(*)::int` })
    .from(auditLog)
    .where(and(eq(auditLog.userEmail, user.email), eq(auditLog.outcome, "exported"), gte(auditLog.at, new Date(now.getTime() - 3600_000))))) as { n: number }[];
  if (n >= EXPORTS_PER_HOUR) return { ok: false, status: 429, error: `You have downloaded ${EXPORTS_PER_HOUR} PDFs in the last hour. Please try again a little later.` };

  const started = Date.now();
  let built: BuiltReport;
  try {
    built = await buildReport(db, user, info, spec, today, now);
  } catch (e) {
    if (!(e instanceof NoAccessError)) throw e;
    await db.insert(auditLog).values({ userEmail: user.email, viewAs: user.viewAs ?? null, question: `Asked for a ${REPORT_NAMES[spec.kind].toLowerCase()} without access to it`, outcome: "refused", durationMs: Date.now() - started });
    return { ok: false, status: 403, error: "You do not have access to this student's data." };
  }
  await db.insert(auditLog).values({ userEmail: user.email, viewAs: user.viewAs ?? null, question: `Downloaded a PDF report. ${built.title}`, outcome: "exported", durationMs: Date.now() - started });
  return { ok: true, filename: built.filename, pdf: built.pdf };
}
