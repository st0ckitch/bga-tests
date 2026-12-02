/**
 * Rule-based "students at risk" flags (spec section 5). Each flag says which rule fired, so the
 * answer can explain itself. Built from the other data functions, so scope is applied the same way.
 */
import type { Db } from "@/db";
import { getAbsenceLimit } from "./attendance";
import { getAutomaticU, getGradeDrops, getMissingMarks } from "./assessment";
import { getBehaviour } from "./behaviour";
import { result, type DataResult, type DateRange, type Scope } from "./types";

export interface RiskRow {
  studentId: string;
  studentName: string | null;
  flags: string[];
  score: number;
}

export interface RiskRules {
  range: DateRange;
  classId?: string;
  /** School rule: 30% absence limit (per class). */
  absenceLimitPct?: number;
  /** Negative behaviour events in the range that count as repeated. */
  behaviourMin?: number;
  /** Compare marks with this semester for "falling marks". Skipped if not given. */
  fromSemester?: string;
}

export async function getStudentsAtRisk(db: Db, scope: Scope, r: RiskRules): Promise<DataResult<RiskRow>> {
  const limit = r.absenceLimitPct ?? 30;
  const behaviourMin = r.behaviourMin ?? 3;
  const [absence, behaviour, missing, autoU, drops] = await Promise.all([
    getAbsenceLimit(db, scope, { range: r.range, classId: r.classId, limitPct: limit, warnFromPct: limit }),
    getBehaviour(db, scope, { range: r.range, classId: r.classId, category: "negative", groupBy: "student" }),
    getMissingMarks(db, scope, { kind: "summative", classId: r.classId }),
    getAutomaticU(db, scope, { classId: r.classId }),
    r.fromSemester ? getGradeDrops(db, scope, { fromSemester: r.fromSemester, classId: r.classId, minSteps: 1 }) : Promise.resolve(null),
  ]);

  const byStudent = new Map<string, RiskRow>();
  const flag = (id: string, name: string | null, text: string) => {
    const row = byStudent.get(id) ?? { studentId: id, studentName: name, flags: [], score: 0 };
    row.flags.push(text);
    row.score++;
    byStudent.set(id, row);
  };
  for (const a of absence.rows) flag(a.studentId, a.studentName, `absence ${a.absencePct}% in ${a.className ?? a.classId}`);
  for (const b of behaviour.rows) if (b.key && b.negative >= behaviourMin) flag(b.key, b.label, `${b.negative} negative behaviour events`);
  const missingCount = new Map<string, { name: string | null; n: number }>();
  for (const m of missing.rows) missingCount.set(m.studentId, { name: m.studentName, n: (missingCount.get(m.studentId)?.n ?? 0) + 1 });
  for (const [id, m] of missingCount) flag(id, m.name, `${m.n} missing summative mark${m.n > 1 ? "s" : ""}`);
  for (const u of autoU.rows) flag(u.studentId, u.studentName, `U on ${u.assessmentName}${u.subjectName ? ` (${u.subjectName})` : ""}`);
  for (const d of drops?.rows ?? []) flag(d.studentId, d.studentName, `${d.subjectName ?? "subject"} down ${d.steps} grade${d.steps > 1 ? "s" : ""} (${d.fromGrade} to ${d.toGrade})`);

  const rows = [...byStudent.values()].sort((a, b) => b.score - a.score || (a.studentName ?? "").localeCompare(b.studentName ?? ""));
  const { range, ...rules } = r;
  return result(rows, {
    source: ["school.attendance_marks", "school.behaviour_events", "school.results", "school.assessments"],
    filters: { ...rules, absenceLimitPct: limit, behaviourMin },
    dateRange: range,
  });
}
