/**
 * Marks. Three grade scales exist (Cambridge letters, Georgian 1-10, DP 1-7): every average and
 * distribution is per grade set and results on different grade sets are never averaged together.
 */
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { assertClassVisible, assertStaffVisible, assertStudentVisible, rowInScope } from "./scope";
import { query, result, type DataResult, type Scope } from "./types";

export interface AssessmentFilters {
  assessmentId?: string;
  /** Matches assessment name, case-insensitive, e.g. "Summative 2". */
  assessmentName?: string;
  classId?: string;
  subjectId?: string;
  studentId?: string;
  teacherId?: string;
  kind?: "summative" | "formative" | "other";
  semester?: string;
}

const FROM = sql`school.assessments a
  left join school.classes c on c.id = a.class_id
  left join school.subjects sub on sub.id = coalesce(a.subject_id, c.subject_id)`;

function assessmentWhere(f: AssessmentFilters): SQL[] {
  const w: SQL[] = [];
  if (f.assessmentId) w.push(sql`a.id = ${f.assessmentId}`);
  if (f.assessmentName) w.push(sql`lower(a.name) = lower(${f.assessmentName})`);
  if (f.classId) w.push(sql`a.class_id = ${f.classId}`);
  if (f.subjectId) w.push(sql`coalesce(a.subject_id, c.subject_id) = ${f.subjectId}`);
  if (f.kind) w.push(sql`a.kind = ${f.kind}`);
  if (f.semester) w.push(sql`a.semester ilike ${like(f.semester)}`);
  if (f.teacherId) w.push(sql`a.class_id in (select ct.class_id from school.class_teachers ct where ct.staff_id = ${f.teacherId})`);
  return w;
}

async function checkFilters(db: Db, scope: Scope, f: AssessmentFilters) {
  if (f.studentId) await assertStudentVisible(db, scope, f.studentId);
  if (f.classId && !f.studentId) assertClassVisible(scope, f.classId);
  if (f.teacherId) assertStaffVisible(scope, f.teacherId);
}

/** Semester names are matched loosely ("Semester 1" matches "2025-26 Semester 1"). */
const like = (v: string) => `%${v.replace(/[%_\\]/g, "")}%`;

const and = (parts: SQL[]) => (parts.length ? sql.join(parts, sql` and `) : sql`true`);

export interface ResultRow {
  studentId: string;
  studentName: string | null;
  assessmentId: string;
  assessmentName: string;
  className: string | null;
  subjectName: string | null;
  semester: string | null;
  grade: string | null;
  points: number | null;
  gradeSetId: string | null;
  gradeSetName: string | null;
  scale: string | null;
}

export async function getResults(db: Db, scope: Scope, f: AssessmentFilters): Promise<DataResult<ResultRow>> {
  await checkFilters(db, scope, f);
  const w = [...assessmentWhere(f), rowInScope(scope, sql`a.class_id`, sql`r.student_id`)];
  if (f.studentId) w.push(sql`r.student_id = ${f.studentId}`);
  const rows = await query<ResultRow>(
    db,
    sql`select r.student_id as "studentId", s.full_name as "studentName", a.id as "assessmentId", a.name as "assessmentName",
          c.name as "className", sub.name as "subjectName", a.semester, r.grade, r.points::float8 as points,
          coalesce(r.grade_set_id, a.grade_set_id) as "gradeSetId", gs.name as "gradeSetName", gs.scale
        from ${FROM}
        join school.results r on r.assessment_id = a.id
        left join school.students s on s.id = r.student_id
        left join school.grade_sets gs on gs.id = coalesce(r.grade_set_id, a.grade_set_id)
        where ${and(w)}
        order by a.name, c.name, s.full_name`,
  );
  return result(rows, { source: ["school.results", "school.assessments"], filters: { ...f } });
}

export interface SummaryRow {
  assessmentId: string;
  assessmentName: string;
  className: string | null;
  gradeSetId: string | null;
  gradeSetName: string | null;
  scale: string | null;
  results: number;
  averagePoints: number | null;
  /** Grade -> number of students, best grade first. */
  distribution: { grade: string; count: number }[];
}

/** "Class average and distribution for Summative 2". One row per assessment, class and grade set. */
export async function getAssessmentSummary(db: Db, scope: Scope, f: AssessmentFilters): Promise<DataResult<SummaryRow>> {
  await checkFilters(db, scope, f);
  const w = [...assessmentWhere(f), rowInScope(scope, sql`a.class_id`, sql`r.student_id`), sql`r.grade is not null`];
  const rows = await query<SummaryRow>(
    db,
    sql`with r as (
          select a.id as assessment_id, a.name as assessment_name, c.name as class_name,
                 coalesce(r.grade_set_id, a.grade_set_id) as grade_set_id, r.grade, r.points
          from ${FROM} join school.results r on r.assessment_id = a.id
          where ${and(w)}),
        d as (
          select assessment_id, grade_set_id, grade, count(*)::int as n, max(points) as p
          from r group by 1, 2, 3)
        select r.assessment_id as "assessmentId", r.assessment_name as "assessmentName", r.class_name as "className",
          r.grade_set_id as "gradeSetId", gs.name as "gradeSetName", gs.scale,
          count(*)::int as results, round(avg(r.points), 2)::float8 as "averagePoints",
          (select json_agg(json_build_object('grade', d.grade, 'count', d.n) order by d.p desc nulls last, d.grade)
             from d where d.assessment_id = r.assessment_id and d.grade_set_id is not distinct from r.grade_set_id) as distribution
        from r left join school.grade_sets gs on gs.id = r.grade_set_id
        group by 1, 2, 3, 4, 5, 6
        order by 2, 3, 5`,
  );
  return result(rows, {
    source: ["school.results", "school.assessments", "school.grade_sets"],
    filters: { ...f },
    note: "Averages are per grade set; different grade scales are never averaged together.",
  });
}

export interface MissingMarkRow {
  assessmentId: string;
  assessmentName: string;
  classId: string;
  className: string | null;
  teacherNames: string | null;
  studentId: string;
  studentName: string | null;
}

/** "Who has no mark for the last summative?" One row per student without a grade. */
export async function getMissingMarks(db: Db, scope: Scope, f: AssessmentFilters): Promise<DataResult<MissingMarkRow>> {
  await checkFilters(db, scope, f);
  const w = [...assessmentWhere(f), rowInScope(scope, sql`a.class_id`, sql`cs.student_id`), sql`(r.id is null or r.grade is null)`];
  if (f.studentId) w.push(sql`cs.student_id = ${f.studentId}`);
  const rows = await query<MissingMarkRow>(
    db,
    sql`select a.id as "assessmentId", a.name as "assessmentName", a.class_id as "classId", c.name as "className",
          (select string_agg(st.full_name, ', ' order by st.full_name) from school.class_teachers ct join school.staff st on st.id = ct.staff_id where ct.class_id = a.class_id) as "teacherNames",
          cs.student_id as "studentId", s.full_name as "studentName"
        from ${FROM}
        join school.class_students cs on cs.class_id = a.class_id
        left join school.results r on r.assessment_id = a.id and r.student_id = cs.student_id
        left join school.students s on s.id = cs.student_id
        where ${and(w)}
        order by a.name, c.name, s.full_name`,
  );
  return result(rows, { source: ["school.assessments", "school.class_students", "school.results"], filters: { ...f } });
}

export interface MarkCompletionRow {
  teacherId: string | null;
  teacherName: string | null;
  assessmentId: string;
  assessmentName: string;
  classId: string;
  className: string | null;
  students: number;
  entered: number;
  missing: number;
  complete: boolean;
  signedOff: boolean;
}

/** "Which teachers have not entered Summative 1 marks?" and sign-off readiness per marksheet. */
export async function getMarkCompletion(db: Db, scope: Scope, f: AssessmentFilters & { onlyIncomplete?: boolean }): Promise<DataResult<MarkCompletionRow>> {
  await checkFilters(db, scope, f);
  const w = [...assessmentWhere(f), rowInScope(scope, sql`a.class_id`, sql`null::text`), sql`a.class_id is not null`];
  const rows = await query<MarkCompletionRow>(
    db,
    sql`with x as (
          select a.id, a.name, a.class_id, c.name as class_name, a.signed_off,
            count(cs.student_id)::int as students,
            count(cs.student_id) filter (where r.grade is not null)::int as entered
          from ${FROM}
          left join school.class_students cs on cs.class_id = a.class_id
          left join school.results r on r.assessment_id = a.id and r.student_id = cs.student_id
          where ${and(w)}
          group by 1, 2, 3, 4, 5)
        select ct.staff_id as "teacherId", st.full_name as "teacherName", x.id as "assessmentId", x.name as "assessmentName",
          x.class_id as "classId", x.class_name as "className", x.students, x.entered, (x.students - x.entered) as missing,
          (x.students = x.entered) as complete, x.signed_off as "signedOff"
        from x
        left join school.class_teachers ct on ct.class_id = x.class_id
        left join school.staff st on st.id = ct.staff_id
        ${f.onlyIncomplete ? sql`where x.students > x.entered` : sql``}
        order by "teacherName" nulls last, x.name, x.class_name`,
  );
  return result(rows, { source: ["school.assessments", "school.class_students", "school.results"], filters: { ...f, onlyIncomplete: f.onlyIncomplete } });
}

export interface GradeChangeRow {
  studentId: string;
  studentName: string | null;
  subjectName: string | null;
  gradeSetName: string | null;
  fromGrade: string;
  toGrade: string;
  steps: number;
}

/**
 * "Who dropped by one grade or more since Semester 1?" Compares each student's latest summative in
 * `fromSemester` with the latest summative after it (or in `toSemester`), per subject, on the same
 * grade set. A step is one place in the grade set's order (by points). See DECISIONS.md D28.
 */
export async function getGradeDrops(
  db: Db,
  scope: Scope,
  f: { fromSemester: string; toSemester?: string; minSteps?: number; classId?: string; subjectId?: string; studentId?: string },
): Promise<DataResult<GradeChangeRow>> {
  await checkFilters(db, scope, f);
  const min = f.minSteps ?? 1;
  const w: SQL[] = [sql`a.kind = 'summative'`, sql`r.grade is not null`, rowInScope(scope, sql`a.class_id`, sql`r.student_id`)];
  if (f.classId) w.push(sql`a.class_id = ${f.classId}`);
  if (f.subjectId) w.push(sql`coalesce(a.subject_id, c.subject_id) = ${f.subjectId}`);
  if (f.studentId) w.push(sql`r.student_id = ${f.studentId}`);
  const rows = await query<GradeChangeRow>(
    db,
    sql`with ranked as (
          select g.grade_set_id, g.grade, row_number() over (partition by g.grade_set_id order by g.points) as step
          from school.grade_set_grades g),
        r as (
          select r.student_id, coalesce(a.subject_id, c.subject_id) as subject_id, coalesce(r.grade_set_id, a.grade_set_id) as grade_set_id,
            a.semester, r.grade, rk.step, coalesce(a.due_on, r.entered_at::date) as at, a.id as aid
          from ${FROM} join school.results r on r.assessment_id = a.id
          join ranked rk on rk.grade_set_id = coalesce(r.grade_set_id, a.grade_set_id) and rk.grade = r.grade
          where ${and(w)}),
        first as (
          select distinct on (student_id, subject_id, grade_set_id) * from r where semester ilike ${like(f.fromSemester)}
          order by student_id, subject_id, grade_set_id, at desc nulls last, aid desc),
        latest as (
          select distinct on (student_id, subject_id, grade_set_id) * from r
          where ${f.toSemester ? sql`semester ilike ${like(f.toSemester)}` : sql`not coalesce(semester ilike ${like(f.fromSemester)}, false)`}
          order by student_id, subject_id, grade_set_id, at desc nulls last, aid desc)
        select f.student_id as "studentId", s.full_name as "studentName", sub.name as "subjectName", gs.name as "gradeSetName",
          f.grade as "fromGrade", l.grade as "toGrade", (f.step - l.step)::int as steps
        from first f
        join latest l on l.student_id = f.student_id and l.subject_id is not distinct from f.subject_id and l.grade_set_id = f.grade_set_id
        left join school.students s on s.id = f.student_id
        left join school.subjects sub on sub.id = f.subject_id
        left join school.grade_sets gs on gs.id = f.grade_set_id
        where f.step - l.step >= ${min}
        order by steps desc, "studentName"`,
  );
  return result(rows, { source: ["school.results", "school.assessments", "school.grade_set_grades"], filters: { ...f, minSteps: min } });
}

/**
 * "Who got an automatic U for a missed summative?" Until Bromcom's own flag for this is confirmed,
 * any U on a summative counts (DECISIONS.md D29).
 */
export async function getAutomaticU(db: Db, scope: Scope, f: AssessmentFilters): Promise<DataResult<ResultRow>> {
  const res = await getResults(db, scope, { ...f, kind: "summative" });
  const rows = res.rows.filter((r) => r.grade?.trim().toUpperCase() === "U");
  return result(rows, { ...res.meta, filters: { ...res.meta.filters, grade: "U" } });
}
