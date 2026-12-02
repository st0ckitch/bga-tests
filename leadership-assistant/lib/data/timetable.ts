/** Timetable, cover and staff absence. Staff data about other teachers: HoD (own department) and SLT only. */
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { assertClassVisible, assertStaffVisible, assertStudentVisible, lessonInScope, staffInScope } from "./scope";
import { checkRange, query, result, type DataResult, type DateRange, type Scope } from "./types";

export interface LessonRow {
  lessonId: string;
  lessonDate: string;
  period: string;
  startsAt: string | null;
  endsAt: string | null;
  classId: string;
  className: string | null;
  subjectName: string | null;
  staffId: string | null;
  teacherName: string | null;
  room: string | null;
  students: number;
  absentSoFar: number;
}

/** "What do I teach today?", "Who is absent from my next class?" (absentSoFar = marked absent). */
export async function getTimetable(
  db: Db,
  scope: Scope,
  f: { range: DateRange; staffId?: string; classId?: string; studentId?: string },
): Promise<DataResult<LessonRow>> {
  checkRange(f.range);
  if (f.staffId) assertStaffVisible(scope, f.staffId);
  if (f.classId) assertClassVisible(scope, f.classId);
  if (f.studentId) await assertStudentVisible(db, scope, f.studentId);
  const w: SQL[] = [sql`l.lesson_date between ${f.range.from}::date and ${f.range.to}::date`];
  // A student's own timetable is visible to whoever can see the student; otherwise lessons in scope.
  if (!f.studentId) w.push(lessonInScope(scope, sql`l.class_id`, sql`l.staff_id`));
  if (f.staffId) w.push(sql`l.staff_id = ${f.staffId}`);
  if (f.classId) w.push(sql`l.class_id = ${f.classId}`);
  if (f.studentId) w.push(sql`l.class_id in (select cs.class_id from school.class_students cs where cs.student_id = ${f.studentId})`);
  const rows = await query<LessonRow>(
    db,
    sql`select l.id as "lessonId", to_char(l.lesson_date, 'YYYY-MM-DD') as "lessonDate", l.period,
          to_char(l.starts_at, 'HH24:MI') as "startsAt", to_char(l.ends_at, 'HH24:MI') as "endsAt",
          l.class_id as "classId", c.name as "className", sub.name as "subjectName", l.staff_id as "staffId",
          st.full_name as "teacherName", l.room,
          (select count(*)::int from school.class_students cs where cs.class_id = l.class_id) as students,
          (select count(*)::int from school.attendance_marks a where a.lesson_id = l.id and a.mark = 'absent') as "absentSoFar"
        from school.lessons l
        left join school.classes c on c.id = l.class_id
        left join school.subjects sub on sub.id = c.subject_id
        left join school.staff st on st.id = l.staff_id
        where ${sql.join(w, sql` and `)}
        order by l.lesson_date, l.starts_at nulls last, l.period`,
  );
  const { range, ...filters } = f;
  return result(rows, { source: ["school.lessons"], filters, dateRange: range });
}

export interface CoverRow {
  id: string;
  lessonDate: string;
  period: string | null;
  activity: string | null;
  absentStaffId: string | null;
  absentStaffName: string | null;
  coverStaffId: string | null;
  coverStaffName: string | null;
}

/** Cover lessons where the staff member is absent or covering. Teachers see only their own. */
export async function getCover(db: Db, scope: Scope, f: { range: DateRange; staffId?: string }): Promise<DataResult<CoverRow>> {
  checkRange(f.range);
  if (f.staffId) assertStaffVisible(scope, f.staffId);
  const w: SQL[] = [
    sql`cl.lesson_date between ${f.range.from}::date and ${f.range.to}::date`,
    sql`(${staffInScope(scope, sql`cl.absent_staff_id`)} or ${staffInScope(scope, sql`cl.cover_staff_id`)})`,
  ];
  if (f.staffId) w.push(sql`(cl.absent_staff_id = ${f.staffId} or cl.cover_staff_id = ${f.staffId})`);
  const rows = await query<CoverRow>(
    db,
    sql`select cl.id, to_char(cl.lesson_date, 'YYYY-MM-DD') as "lessonDate", cl.period, cl.activity,
          cl.absent_staff_id as "absentStaffId", a.full_name as "absentStaffName",
          cl.cover_staff_id as "coverStaffId", c.full_name as "coverStaffName"
        from school.cover_lessons cl
        left join school.staff a on a.id = cl.absent_staff_id
        left join school.staff c on c.id = cl.cover_staff_id
        where ${sql.join(w, sql` and `)}
        order by cl.lesson_date, cl.period`,
  );
  const { range, ...filters } = f;
  return result(rows, { source: ["school.cover_lessons"], filters, dateRange: range });
}

export interface StaffAbsenceRow {
  staffId: string;
  staffName: string | null;
  startsOn: string;
  endsOn: string;
  days: number;
  reason: string | null;
}

/** Staff absences overlapping the range. Reasons are categories only; illness details are never stored. */
export async function getStaffAbsences(db: Db, scope: Scope, f: { range: DateRange; staffId?: string }): Promise<DataResult<StaffAbsenceRow>> {
  checkRange(f.range);
  if (f.staffId) assertStaffVisible(scope, f.staffId);
  const w: SQL[] = [sql`sa.starts_on <= ${f.range.to}::date and sa.ends_on >= ${f.range.from}::date`, staffInScope(scope, sql`sa.staff_id`)];
  if (f.staffId) w.push(sql`sa.staff_id = ${f.staffId}`);
  const rows = await query<StaffAbsenceRow>(
    db,
    sql`select sa.staff_id as "staffId", st.full_name as "staffName", to_char(sa.starts_on, 'YYYY-MM-DD') as "startsOn",
          to_char(sa.ends_on, 'YYYY-MM-DD') as "endsOn",
          (least(sa.ends_on, ${f.range.to}::date) - greatest(sa.starts_on, ${f.range.from}::date) + 1)::int as days, sa.reason
        from school.staff_absences sa left join school.staff st on st.id = sa.staff_id
        where ${sql.join(w, sql` and `)}
        order by sa.starts_on, st.full_name`,
  );
  const { range, ...filters } = f;
  return result(rows, { source: ["school.staff_absences"], filters, dateRange: range, note: "days = calendar days inside the range" });
}
