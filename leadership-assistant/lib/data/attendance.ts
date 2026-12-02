/**
 * Lesson attendance. BGA takes attendance per lesson; AM/PM session marks are derived from it, so
 * every figure here uses lesson-level marks. Marks: present | late | absent | other. "other" (e.g.
 * not required) is left out of the percentages. Attendance % = (present + late) / (present + late + absent).
 */
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { assertClassVisible, assertStaffVisible, assertStudentVisible, rowInScope } from "./scope";
import { checkRange, query, result, type DataResult, type DateRange, type Scope } from "./types";

export type AttendanceGroupBy = "student" | "class" | "year_group" | "tutor_group" | "section" | "week" | "total";

export interface AttendanceFilters {
  range: DateRange;
  studentId?: string;
  classId?: string;
  yearGroupId?: string;
  tutorGroupId?: string;
  teacherId?: string;
}

export interface AttendanceRow {
  key: string | null;
  label: string | null;
  lessons: number;
  present: number;
  late: number;
  absent: number;
  attendancePct: number | null;
  absencePct: number | null;
}

const SOURCE = ["school.attendance_marks"];

function groupExprs(by: AttendanceGroupBy): { key: SQL; label: SQL } {
  switch (by) {
    case "student":
      return { key: sql`a.student_id`, label: sql`s.full_name` };
    case "class":
      return { key: sql`a.class_id`, label: sql`c.name` };
    case "year_group":
      return { key: sql`s.year_group_id`, label: sql`yg.name` };
    case "tutor_group":
      return { key: sql`s.tutor_group_id`, label: sql`tg.name` };
    case "section":
      return { key: sql`yg.section`, label: sql`yg.section` };
    case "week":
      return { key: sql`to_char(date_trunc('week', a.lesson_date), 'YYYY-MM-DD')`, label: sql`to_char(date_trunc('week', a.lesson_date), 'YYYY-MM-DD')` };
    case "total":
      return { key: sql`null::text`, label: sql`'All'::text` };
  }
}

/** Shared WHERE for marks: date range, filters and the user's scope. */
export function marksWhere(scope: Scope, f: AttendanceFilters): SQL {
  const parts: SQL[] = [sql`a.lesson_date between ${f.range.from}::date and ${f.range.to}::date`, rowInScope(scope, sql`a.class_id`, sql`a.student_id`)];
  if (f.studentId) parts.push(sql`a.student_id = ${f.studentId}`);
  if (f.classId) parts.push(sql`a.class_id = ${f.classId}`);
  if (f.yearGroupId) parts.push(sql`s.year_group_id = ${f.yearGroupId}`);
  if (f.tutorGroupId) parts.push(sql`s.tutor_group_id = ${f.tutorGroupId}`);
  if (f.teacherId) parts.push(sql`a.class_id in (select ct.class_id from school.class_teachers ct where ct.staff_id = ${f.teacherId})`);
  return sql.join(parts, sql` and `);
}

const FROM = sql`school.attendance_marks a
  left join school.students s on s.id = a.student_id
  left join school.classes c on c.id = a.class_id
  left join school.year_groups yg on yg.id = s.year_group_id
  left join school.tutor_groups tg on tg.id = s.tutor_group_id`;

const COUNTS = sql`
  count(*) filter (where a.mark in ('present','late','absent'))::int as lessons,
  count(*) filter (where a.mark = 'present')::int as present,
  count(*) filter (where a.mark = 'late')::int as late,
  count(*) filter (where a.mark = 'absent')::int as absent,
  round(100.0 * count(*) filter (where a.mark in ('present','late')) / nullif(count(*) filter (where a.mark in ('present','late','absent')), 0), 1)::float8 as "attendancePct",
  round(100.0 * count(*) filter (where a.mark = 'absent') / nullif(count(*) filter (where a.mark in ('present','late','absent')), 0), 1)::float8 as "absencePct"`;

async function checkFilters(db: Db, scope: Scope, f: AttendanceFilters) {
  checkRange(f.range);
  if (f.studentId) await assertStudentVisible(db, scope, f.studentId);
  // With a student given, rows are already limited by the student's visibility.
  if (f.classId && !f.studentId) assertClassVisible(scope, f.classId);
  if (f.teacherId) assertStaffVisible(scope, f.teacherId);
}

/** Totals and percentages by student, class, year group, tutor group, section, week or overall. */
export async function getAttendance(db: Db, scope: Scope, f: AttendanceFilters & { groupBy?: AttendanceGroupBy }): Promise<DataResult<AttendanceRow>> {
  await checkFilters(db, scope, f);
  const by = f.groupBy ?? "total";
  const g = groupExprs(by);
  const rows = await query<AttendanceRow>(
    db,
    sql`select ${g.key} as key, ${g.label} as label, ${COUNTS}
        from ${FROM}
        where ${marksWhere(scope, f)}
        group by 1, 2
        having count(*) filter (where a.mark in ('present','late','absent')) > 0
        order by ${by === "week" ? sql`1` : sql`2 nulls last`}`,
  );
  return result(rows, { source: SOURCE, filters: { ...omitRange(f), groupBy: by }, dateRange: f.range });
}

export interface LateRow {
  studentId: string;
  studentName: string | null;
  lates: number;
}

/** "Who was late 3 or more times in November?" */
export async function getLateStudents(db: Db, scope: Scope, f: AttendanceFilters & { minLates?: number }): Promise<DataResult<LateRow>> {
  await checkFilters(db, scope, f);
  const min = f.minLates ?? 3;
  const rows = await query<LateRow>(
    db,
    sql`select a.student_id as "studentId", s.full_name as "studentName", count(*)::int as lates
        from ${FROM}
        where ${marksWhere(scope, f)} and a.mark = 'late'
        group by 1, 2 having count(*) >= ${min}
        order by 3 desc, 2`,
  );
  return result(rows, { source: SOURCE, filters: { ...omitRange(f), minLates: min }, dateRange: f.range });
}

export interface AbsenceLimitRow {
  studentId: string;
  studentName: string | null;
  classId: string;
  className: string | null;
  lessons: number;
  absent: number;
  absencePct: number;
  status: "over" | "close";
}

/**
 * School rule: 30% absence limit, per student per class (subject) over the period.
 * "Close" means at or above warnFrom (default 25%) but below the limit. See DECISIONS.md D27.
 */
export async function getAbsenceLimit(
  db: Db,
  scope: Scope,
  f: AttendanceFilters & { limitPct?: number; warnFromPct?: number },
): Promise<DataResult<AbsenceLimitRow>> {
  await checkFilters(db, scope, f);
  const limit = f.limitPct ?? 30;
  const warn = f.warnFromPct ?? 25;
  const rows = await query<AbsenceLimitRow>(
    db,
    sql`with x as (
          select a.student_id, s.full_name, a.class_id, c.name as class_name,
            count(*) filter (where a.mark in ('present','late','absent'))::int as lessons,
            count(*) filter (where a.mark = 'absent')::int as absent
          from ${FROM}
          where ${marksWhere(scope, f)} and a.class_id is not null
          group by 1, 2, 3, 4)
        select student_id as "studentId", full_name as "studentName", class_id as "classId", class_name as "className",
          lessons, absent, round(100.0 * absent / lessons, 1)::float8 as "absencePct",
          case when 100.0 * absent / lessons >= ${limit} then 'over' else 'close' end as status
        from x where lessons > 0 and 100.0 * absent / lessons >= ${warn}
        order by "absencePct" desc, "studentName"`,
  );
  return result(rows, { source: SOURCE, filters: { ...omitRange(f), limitPct: limit, warnFromPct: warn }, dateRange: f.range });
}

function omitRange<T extends { range: DateRange }>(f: T): Record<string, string | number | undefined> {
  const { range: _r, ...rest } = f;
  return Object.fromEntries(Object.entries(rest).filter(([k]) => k !== "groupBy" && k !== "minLates" && k !== "limitPct" && k !== "warnFromPct")) as Record<string, string | undefined>;
}
