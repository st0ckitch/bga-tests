/**
 * run_query: one read-only SELECT over the scoped views, with a row limit and a timeout.
 * Runs in a transaction that is always rolled back, as the assistant_reader role, which can only
 * read the views in schema "scoped". The views filter by the scope written for this connection.
 */
import { sql } from "drizzle-orm";
import type { Db } from "@/db";
import { checkSelect } from "@/lib/ai/sqlguard";
import { BadInputError, result, type DataResult, type Scope } from "./types";

export const QUERY_VIEWS = [
  "students(id, full_name, first_name, last_name, year_group_id, tutor_group_id, on_roll, joined_on, left_on, gender, house, birth_month, age_years) -- count on_roll = true unless asked about leavers; gender: male|female; birth_month: 'YYYY-MM' (the day is not stored); age_years: whole years from birth_month",
  "student_sen(id, student_id, provision, category, broad_area, starts_on, ends_on, review_on) -- SEN register, one row per provision, as BGA records it; current = ends_on null or in the future",
  "student_sen_needs(id, student_id, need_type, priority, starts_on, ends_on) -- SEN need types per student; priority as Bromcom records it",
  "student_addresses(student_id, town, locality, street, building, street_name) -- where students live, street level only (no house or flat numbers); whole-school access only. Bromcom's address fields as BGA fills them in (street may hold the district, building the neighbourhood): look at the values with group by first. building only when 3+ students share it; street_name: the street from the first address line",
  "staff(id, full_name, current, left_on, job_title, staff_type, is_supply) -- Bromcom keeps leavers: count current = true unless asked otherwise",
  "year_groups(id, name, section, sort_order)",
  "tutor_groups(id, name, year_group_id, tutor_staff_id)",
  "departments(id, name)",
  "subjects(id, name, department_id)",
  "classes(id, name, subject_id, year_group_id)",
  "class_teachers(class_id, staff_id)",
  "class_students(class_id, student_id)",
  "lessons(id, class_id, staff_id, room, lesson_date, period, starts_at, ends_at)",
  "attendance_marks(id, student_id, class_id, lesson_id, lesson_date, period, mark, code, reason) -- lesson registers; mark: present|late|absent|other",
  "session_marks(id, student_id, group_id, session_date, session, mark, code, reason) -- AM/PM registration per school day (the only attendance before Sep 2026); session: AM|PM",
  "assessments(id, name, class_id, subject_id, kind, semester, grade_set_id, due_on, lock_on, signed_off) -- kind: summative|formative|other",
  "results(id, assessment_id, student_id, grade, points, grade_set_id, entered_at)",
  "grade_sets(id, name, scale) -- scale: cambridge|georgian|dp|other; never average across scales",
  "grade_set_grades(grade_set_id, grade, points)",
  "result_comments(id, student_id, assessment_id, subject_id, comment, author_staff_id, created_at)",
  "behaviour_events(id, student_id, event_date, type_name, category, points, staff_id, class_id, comment) -- category: positive|negative|neutral",
  "detentions(id, student_id, detention_date, status)",
  "cover_lessons(id, lesson_id, class_id, lesson_date, period, activity, absent_staff_id, cover_staff_id)",
  "staff_absences(id, staff_id, starts_on, ends_on, reason)",
];

class Rollback extends Error {
  constructor(readonly rows: Record<string, unknown>[]) {
    super("rollback");
  }
}

export async function runQuery(
  db: Db,
  scope: Scope,
  text: string,
  opts: { limit?: number; timeoutMs?: number } = {},
): Promise<DataResult<Record<string, unknown>>> {
  const guard = checkSelect(text);
  if (!guard.ok) throw new BadInputError(guard.reason);
  const limit = Math.min(opts.limit ?? 200, 1000);
  const timeout = Math.min(opts.timeoutMs ?? 5000, 20000);
  let rows: Record<string, unknown>[] = [];
  try {
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`insert into scope_ctl.session_scope (pid, scope) values (pg_backend_pid(), ${JSON.stringify(scope)}::jsonb)
            on conflict (pid) do update set scope = excluded.scope, at = now()`,
      );
      await tx.execute(sql.raw(`set local statement_timeout = ${timeout}`));
      await tx.execute(sql.raw(`set local search_path = scoped`));
      await tx.execute(sql.raw(`set local role assistant_reader`));
      await tx.execute(sql.raw(`set transaction read only`));
      const out = (await tx.execute(sql.raw(`select * from (${guard.sql}) as q limit ${limit + 1}`))) as unknown as Record<string, unknown>[];
      throw new Rollback([...out]);
    });
  } catch (e) {
    if (e instanceof Rollback) rows = e.rows;
    else {
      const msg = (e as { cause?: { message?: string } }).cause?.message ?? (e as Error).message;
      if (/permission denied/i.test(msg)) throw new BadInputError("That table is not available. Use the listed views only.");
      if (/statement timeout|canceling statement/i.test(msg)) throw new BadInputError(`The query took longer than ${timeout / 1000}s.`);
      throw new BadInputError(`Query error: ${msg.split("\n")[0]}`);
    }
  }
  const truncated = rows.length > limit;
  return result(truncated ? rows.slice(0, limit) : rows, {
    source: ["scoped views (run_query)"],
    filters: { sql: guard.sql },
    note: truncated ? `Only the first ${limit} rows are returned.` : undefined,
  });
}
