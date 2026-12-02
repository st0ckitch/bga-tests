/** Register completeness: lessons that happened with no lesson marks at all. */
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { assertClassVisible, assertStaffVisible, lessonInScope } from "./scope";
import { checkRange, query, result, type DataResult, type DateRange, type Scope } from "./types";

export interface MissingRegisterRow {
  lessonId: string;
  lessonDate: string;
  period: string;
  classId: string;
  className: string | null;
  staffId: string | null;
  teacherName: string | null;
}

const NO_MARKS = sql`not exists (select 1 from school.attendance_marks a where a.lesson_id = l.id)`;

function where(scope: Scope, f: { range: DateRange; staffId?: string; classId?: string }, today: string): SQL {
  const w: SQL[] = [
    sql`l.lesson_date between ${f.range.from}::date and least(${f.range.to}::date, ${today}::date)`,
    lessonInScope(scope, sql`l.class_id`, sql`l.staff_id`),
  ];
  if (f.staffId) w.push(sql`l.staff_id = ${f.staffId}`);
  if (f.classId) w.push(sql`l.class_id = ${f.classId}`);
  return sql.join(w, sql` and `);
}

/** "Which lessons last week have no register?" Lessons after `today` are never counted. */
export async function getMissingRegisters(
  db: Db,
  scope: Scope,
  f: { range: DateRange; staffId?: string; classId?: string; today?: string },
): Promise<DataResult<MissingRegisterRow>> {
  checkRange(f.range);
  if (f.staffId) assertStaffVisible(scope, f.staffId);
  if (f.classId) assertClassVisible(scope, f.classId);
  const today = f.today ?? new Date().toISOString().slice(0, 10);
  const rows = await query<MissingRegisterRow>(
    db,
    sql`select l.id as "lessonId", to_char(l.lesson_date, 'YYYY-MM-DD') as "lessonDate", l.period, l.class_id as "classId",
          c.name as "className", l.staff_id as "staffId", st.full_name as "teacherName"
        from school.lessons l left join school.classes c on c.id = l.class_id left join school.staff st on st.id = l.staff_id
        where ${where(scope, f, today)} and ${NO_MARKS}
        order by l.lesson_date, l.period, c.name`,
  );
  const { range, today: _t, ...filters } = f;
  return result(rows, { source: ["school.lessons", "school.attendance_marks"], filters, dateRange: range });
}

export interface RegisterCompletionRow {
  staffId: string | null;
  teacherName: string | null;
  lessons: number;
  missing: number;
  completionPct: number | null;
}

/** Register completion rate by teacher (SLT staff view, HoD department view). */
export async function getRegisterCompletion(
  db: Db,
  scope: Scope,
  f: { range: DateRange; staffId?: string; today?: string },
): Promise<DataResult<RegisterCompletionRow>> {
  checkRange(f.range);
  if (f.staffId) assertStaffVisible(scope, f.staffId);
  const today = f.today ?? new Date().toISOString().slice(0, 10);
  const rows = await query<RegisterCompletionRow>(
    db,
    sql`select l.staff_id as "staffId", st.full_name as "teacherName", count(*)::int as lessons,
          count(*) filter (where ${NO_MARKS})::int as missing,
          round(100.0 * count(*) filter (where not (${NO_MARKS})) / count(*), 1)::float8 as "completionPct"
        from school.lessons l left join school.staff st on st.id = l.staff_id
        where ${where(scope, f, today)}
        group by 1, 2 order by "completionPct" asc nulls last, "teacherName"`,
  );
  const { range, today: _t, ...filters } = f;
  return result(rows, { source: ["school.lessons", "school.attendance_marks"], filters, dateRange: range });
}
