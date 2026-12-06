import { sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { arr, NoAccessError, query, type Scope } from "./types";

/** Row is visible if its class is in scope or its student is in scope. */
export function rowInScope(scope: Scope, classCol: SQL, studentCol: SQL): SQL {
  if (scope.all) return sql`true`;
  return sql`(${classCol} = any(${arr(scope.classIds)}) or ${studentCol} = any(${arr(scope.studentIds)}))`;
}

export function classInScope(scope: Scope, classCol: SQL): SQL {
  if (scope.all) return sql`true`;
  return sql`${classCol} = any(${arr(scope.classIds)})`;
}

/** Lessons: own classes, or lessons taught by staff in scope. */
export function lessonInScope(scope: Scope, classCol: SQL, staffCol: SQL): SQL {
  if (scope.all) return sql`true`;
  return sql`(${classCol} = any(${arr(scope.classIds)}) or ${staffCol} = any(${arr(scope.staffIds)}))`;
}

export function staffInScope(scope: Scope, staffCol: SQL): SQL {
  if (scope.all) return sql`true`;
  return sql`${staffCol} = any(${arr(scope.staffIds)})`;
}

/** Student is visible if in scope directly or enrolled in a class in scope. */
export function studentInScope(scope: Scope, studentCol: SQL): SQL {
  if (scope.all) return sql`true`;
  return sql`(${studentCol} = any(${arr(scope.studentIds)}) or exists (select 1 from school.class_students cs where cs.student_id = ${studentCol} and cs.class_id = any(${arr(scope.classIds)})))`;
}

/** Daily (session) attendance follows the student alone: their tutor group or section, or the whole school. */
export function studentDirectlyInScope(scope: Scope, studentCol: SQL): SQL {
  if (scope.all) return sql`true`;
  return sql`${studentCol} = any(${arr(scope.studentIds)})`;
}

export function assertStudentDirectlyVisible(scope: Scope, studentId: string): void {
  if (!scope.all && !scope.studentIds.includes(studentId)) throw new NoAccessError("this student's daily attendance");
}

export async function assertStudentVisible(db: Db, scope: Scope, studentId: string): Promise<void> {
  if (scope.all) return;
  const rows = await query<{ ok: boolean }>(db, sql`select ${studentInScope(scope, sql`${studentId}::text`)} as ok`);
  if (!rows[0]?.ok) throw new NoAccessError("this student");
}

export function assertClassVisible(scope: Scope, classId: string): void {
  if (!scope.all && !scope.classIds.includes(classId)) throw new NoAccessError("this class");
}

export function assertStaffVisible(scope: Scope, staffId: string): void {
  if (!scope.all && !scope.staffIds.includes(staffId)) throw new NoAccessError("this staff member's data");
}
