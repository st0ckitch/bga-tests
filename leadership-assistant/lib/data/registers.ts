/** Register completeness: lessons that happened with no lesson marks at all. */
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { assertClassVisible, assertStaffVisible, lessonInScope, studentDirectlyInScope } from "./scope";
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

/* ------------------------------------------------------------------------------------------------
 * Register completeness (DECISIONS.md D60). At BGA most lessons and AM/PM sessions this school year
 * have no mark in Bromcom itself, so every attendance figure covers only the marked ones. These
 * functions measure how complete the registers are, for the Sync status page, the Overview and the
 * model's context. Counts only, no student data. Lessons and sessions are counted up to yesterday:
 * today's registers may still be open.
 * ---------------------------------------------------------------------------------------------- */

/** The day before an ISO date. */
function dayBefore(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Lessons that need a register: their class has students. */
const NEEDS_REGISTER = sql`exists (select 1 from school.class_students cs where cs.class_id = l.class_id)`;

export interface RegisterWeek {
  /** Monday of the week. */
  week: string;
  /** Days with timetabled lessons. */
  schoolDays: number;
  /** Timetabled lessons whose class has students. */
  lessons: number;
  /** Of those, lessons with at least one mark. */
  withRegister: number;
  /** AM/PM session marks (one per student, day and session). */
  sessionMarks: number;
  /** Students on roll today x 2 x school days. */
  sessionsExpected: number;
}

/** Register completeness per week for the whole school (admin Sync status page). */
export async function registerWeeks(db: Db, f: { range: DateRange; today: string }): Promise<RegisterWeek[]> {
  checkRange(f.range);
  const to = [f.range.to, dayBefore(f.today)].sort()[0];
  if (to < f.range.from) return [];
  return query<RegisterWeek>(
    db,
    sql`with l as (
          select date_trunc('week', l.lesson_date)::date as wk, l.lesson_date as d, ${NEEDS_REGISTER} as needs,
            exists (select 1 from school.attendance_marks a where a.lesson_id = l.id) as marked
          from school.lessons l where l.lesson_date between ${f.range.from}::date and ${to}::date),
        w as (select wk, count(distinct d)::int as days, count(*) filter (where needs)::int as lessons, count(*) filter (where needs and marked)::int as marked from l group by wk),
        s as (select date_trunc('week', session_date)::date as wk, count(distinct (student_id, session_date, session))::int as marks
              from school.session_marks where session_date between ${f.range.from}::date and ${to}::date group by 1),
        r as (select count(*)::int as n from school.students where on_roll)
        select to_char(coalesce(w.wk, s.wk), 'YYYY-MM-DD') as week, coalesce(w.days, 0) as "schoolDays", coalesce(w.lessons, 0) as lessons,
          coalesce(w.marked, 0) as "withRegister", coalesce(s.marks, 0) as "sessionMarks", (r.n * 2 * coalesce(w.days, 0))::int as "sessionsExpected"
        from w full join s on s.wk = w.wk cross join r order by 1`,
  );
}

export interface RegisterSummary {
  from: string;
  /** The last day counted: the period's end or yesterday, whichever is earlier. */
  to: string;
  schoolDays: number;
  lessons: number;
  withRegister: number;
  /** Null when the user sees no student's AM/PM marks (a teacher sees lesson marks only). */
  sessionMarks: number | null;
  sessionsExpected: number | null;
}

/**
 * How complete the registers are in a period, within the user's access: lessons they can see
 * (lessonInScope) and AM/PM sessions of students they can see directly (tutor group, section or the
 * whole school). Null when nothing in the period has happened yet or there is no timetable for it.
 */
export async function registerSummary(db: Db, scope: Scope, f: { range: DateRange; today: string }): Promise<RegisterSummary | null> {
  checkRange(f.range);
  const to = [f.range.to, dayBefore(f.today)].sort()[0];
  if (to < f.range.from) return null;
  const between = sql`between ${f.range.from}::date and ${to}::date`;
  const [l] = await query<{ days: number; lessons: number; marked: number }>(
    db,
    sql`select (select count(distinct lesson_date)::int from school.lessons where lesson_date ${between}) as days,
          count(*)::int as lessons,
          count(*) filter (where exists (select 1 from school.attendance_marks a where a.lesson_id = l.id))::int as marked
        from school.lessons l where l.lesson_date ${between} and ${NEEDS_REGISTER} and ${lessonInScope(scope, sql`l.class_id`, sql`l.staff_id`)}`,
  );
  if (!l || l.days === 0) return null;
  let sessionMarks: number | null = null;
  let sessionsExpected: number | null = null;
  const direct = scope.all || scope.studentIds.length > 0;
  if (direct) {
    const [s] = await query<{ students: number; marks: number }>(
      db,
      sql`select (select count(*)::int from school.students s where s.on_roll and ${studentDirectlyInScope(scope, sql`s.id`)}) as students,
            (select count(distinct (m.student_id, m.session_date, m.session))::int from school.session_marks m
             where m.session_date ${between} and ${studentDirectlyInScope(scope, sql`m.student_id`)}) as marks`,
    );
    if (s && s.students > 0) {
      sessionMarks = s.marks;
      sessionsExpected = s.students * 2 * l.days;
    }
  }
  if (l.lessons === 0 && sessionsExpected === null) return null;
  return { from: f.range.from, to, schoolDays: l.days, lessons: l.lessons, withRegister: l.marked, sessionMarks, sessionsExpected };
}

/** Below this share, figures built on registers need a warning. */
export const REGISTER_WARN_PCT = 90;

export const share = (part: number, whole: number): number => (whole > 0 ? Math.round((1000 * part) / whole) / 10 : 0);

/** True when lessons or sessions in the summary are less than REGISTER_WARN_PCT marked. */
export function registersThin(s: RegisterSummary | null): boolean {
  if (!s) return false;
  const lessonsThin = s.lessons > 0 && share(s.withRegister, s.lessons) < REGISTER_WARN_PCT;
  const sessionsThin = s.sessionsExpected !== null && s.sessionsExpected > 0 && share(s.sessionMarks ?? 0, s.sessionsExpected) < REGISTER_WARN_PCT;
  return lessonsThin || sessionsThin;
}

const n = (v: number) => v.toLocaleString("en-GB");

/** One line for the model's context when registers are thin in the chat's period; null otherwise. */
export function registerLine(s: RegisterSummary | null): string | null {
  if (!s || !registersThin(s)) return null;
  const parts: string[] = [];
  if (s.lessons > 0) parts.push(`${n(s.withRegister)} of ${n(s.lessons)} timetabled lessons the user can see have a register (${share(s.withRegister, s.lessons)}%)`);
  if (s.sessionsExpected) parts.push(`${n(s.sessionMarks ?? 0)} of ${n(s.sessionsExpected)} expected AM/PM sessions have a mark (${share(s.sessionMarks ?? 0, s.sessionsExpected)}%)`);
  return (
    `Registers in Bromcom for ${s.from} to ${s.to}: ${parts.join("; ")}. ` +
    "Attendance figures cover only the marked lessons and sessions, and a lesson with no register is not an absence. " +
    "In any attendance answer, say how complete the registers are, and never present the figures as everyone's attendance."
  );
}

export interface BromcomSessionTotal {
  /** Start year of the school year, e.g. 2026 for 2026/27. */
  startYear: number;
  students: number;
  /** Sessions Bromcom expected a mark for. */
  possible: number;
  /** Sessions with a mark (present, authorised or unauthorised absence). */
  marked: number;
}

/**
 * Bromcom's own per-student year totals (the AttendanceSessions entity), summed per school year.
 * possible minus marked is the number of sessions Bromcom itself holds no mark for, which shows the
 * gaps are in Bromcom and not in the copy. Whole school; admin page only.
 */
export async function bromcomSessionTotals(db: Db): Promise<BromcomSessionTotal[]> {
  const num = (k: string) => sql.raw(`case when jsonb_typeof(data->'${k}') = 'number' then (data->>'${k}')::numeric else 0 end`);
  return query<BromcomSessionTotal>(
    db,
    sql`select (data->>'year')::int as "startYear", count(*)::int as students, sum(${num("possible")})::int as possible,
          sum(${num("attended")} + ${num("authorised")} + ${num("unauthorised")})::int as marked
        from bromcom_attendance_sessions where data->>'year' ~ '^[0-9]{4}$' group by 1 order by 1 desc`,
  );
}
