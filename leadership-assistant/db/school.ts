/**
 * The app's own data model, in the Postgres schema "school". These are OUR names, not Bromcom's:
 * the data layer (lib/data) reads only these tables. They are rebuilt from the raw Bromcom tables by
 * lib/bromcom/transform.ts using the column mapping in lib/bromcom/mapping.ts, which is filled in
 * from the real sandbox columns. See DECISIONS.md D25.
 */
import { boolean, date, index, integer, numeric, pgSchema, primaryKey, text, time, timestamp } from "drizzle-orm/pg-core";

export const school = pgSchema("school");

export const students = school.table(
  "students",
  {
    id: text("id").primaryKey(),
    fullName: text("full_name").notNull(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    yearGroupId: text("year_group_id"),
    tutorGroupId: text("tutor_group_id"),
    onRoll: boolean("on_roll").notNull().default(true),
    joinedOn: date("joined_on"),
    leftOn: date("left_on"),
    /** male | female, or Bromcom's own word in lower case. */
    gender: text("gender"),
    /** The student's house, as named in Bromcom. */
    house: text("house"),
    /** Year and month of birth, "2013-04" (D62). The day of birth is never stored. */
    birthMonth: text("birth_month"),
  },
  (t) => [index("students_year_group_idx").on(t.yearGroupId), index("students_tutor_group_idx").on(t.tutorGroupId)],
);

/**
 * The SEN register (DECISIONS.md D62): each provision a student has, with its category and broad
 * area of need, as BGA records them in Bromcom. Need notes are never stored. Seen like other
 * student data: teachers for students they teach, tutors for tutees, heads for their area.
 */
export const studentSen = school.table(
  "student_sen",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id").notNull(),
    provision: text("provision"),
    category: text("category"),
    broadArea: text("broad_area"),
    startsOn: date("starts_on"),
    endsOn: date("ends_on"),
    reviewOn: date("review_on"),
  },
  (t) => [index("student_sen_student_idx").on(t.studentId)],
);

/** SEN need types per student (D62), e.g. a specific learning difficulty; priority as Bromcom has it (primary need first). */
export const studentSenNeeds = school.table(
  "student_sen_needs",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id").notNull(),
    needType: text("need_type").notNull(),
    priority: text("priority"),
    startsOn: date("starts_on"),
    endsOn: date("ends_on"),
  },
  (t) => [index("student_sen_needs_student_idx").on(t.studentId)],
);

/**
 * Where a student lives, street level only (D62): Bromcom's address fields as BGA fills them in,
 * with house and flat numbers removed before anything is stored. `building` is kept only when at
 * least 3 students share it, so it can never point at one family's building. `street_name` is the
 * street taken from the first address line. Seen only with whole-school access.
 */
export const studentAddresses = school.table("student_addresses", {
  studentId: text("student_id").primaryKey(),
  town: text("town"),
  locality: text("locality"),
  street: text("street"),
  building: text("building"),
  streetName: text("street_name"),
});

export const staff = school.table("staff", {
  id: text("id").primaryKey(),
  fullName: text("full_name").notNull(),
  email: text("email"),
  /** Still working at the school (no end date, or ending today or later). */
  current: boolean("current").notNull().default(true),
  leftOn: date("left_on"),
  jobTitle: text("job_title"),
  /** Bromcom staff type, e.g. teaching / support. */
  staffType: text("staff_type"),
  isSupply: boolean("is_supply").notNull().default(false),
});

/** section: "Primary" | "Secondary" (or as named at BGA). */
export const yearGroups = school.table("year_groups", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  section: text("section"),
  sortOrder: integer("sort_order"),
});

export const tutorGroups = school.table("tutor_groups", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  yearGroupId: text("year_group_id"),
  tutorStaffId: text("tutor_staff_id"),
});

export const departments = school.table("departments", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
});

export const subjects = school.table("subjects", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  departmentId: text("department_id"),
});

/** Teaching groups ("8 Blue Maths"). */
export const classes = school.table(
  "classes",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    subjectId: text("subject_id"),
    yearGroupId: text("year_group_id"),
  },
  (t) => [index("classes_subject_idx").on(t.subjectId)],
);

export const classTeachers = school.table("class_teachers", { classId: text("class_id").notNull(), staffId: text("staff_id").notNull() }, (t) => [
  primaryKey({ columns: [t.classId, t.staffId] }),
  index("class_teachers_staff_idx").on(t.staffId),
]);

export const classStudents = school.table("class_students", { classId: text("class_id").notNull(), studentId: text("student_id").notNull() }, (t) => [
  primaryKey({ columns: [t.classId, t.studentId] }),
  index("class_students_student_idx").on(t.studentId),
]);

/** One dated lesson. */
export const lessons = school.table(
  "lessons",
  {
    id: text("id").primaryKey(),
    classId: text("class_id").notNull(),
    staffId: text("staff_id"),
    room: text("room"),
    lessonDate: date("lesson_date").notNull(),
    period: text("period").notNull(),
    startsAt: time("starts_at"),
    endsAt: time("ends_at"),
  },
  (t) => [index("lessons_date_idx").on(t.lessonDate), index("lessons_class_date_idx").on(t.classId, t.lessonDate), index("lessons_staff_date_idx").on(t.staffId, t.lessonDate)],
);

/** Lesson-level register mark. mark: present | late | absent | other. reason: admin-entered code, may change later. */
export const attendanceMarks = school.table(
  "attendance_marks",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id").notNull(),
    classId: text("class_id"),
    lessonId: text("lesson_id"),
    lessonDate: date("lesson_date").notNull(),
    period: text("period"),
    mark: text("mark").notNull(),
    code: text("code"),
    reason: text("reason"),
  },
  (t) => [
    index("attendance_student_date_idx").on(t.studentId, t.lessonDate),
    index("attendance_class_date_idx").on(t.classId, t.lessonDate),
    index("attendance_lesson_idx").on(t.lessonId),
    index("attendance_date_idx").on(t.lessonDate),
  ],
);

/**
 * AM/PM registration mark per student per school day (DECISIONS.md D59). Bromcom holds these for BGA
 * from September 2025; lesson marks only from September 2026. group_id is the registration group.
 * mark: present | late | absent | other.
 */
export const sessionMarks = school.table(
  "session_marks",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id").notNull(),
    groupId: text("group_id"),
    sessionDate: date("session_date").notNull(),
    session: text("session").notNull(), // AM | PM
    mark: text("mark").notNull(),
    code: text("code"),
    reason: text("reason"),
  },
  (t) => [index("session_marks_student_date_idx").on(t.studentId, t.sessionDate), index("session_marks_date_idx").on(t.sessionDate)],
);

export const staffAbsences = school.table("staff_absences", {
  id: text("id").primaryKey(),
  staffId: text("staff_id").notNull(),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on").notNull(),
  reason: text("reason"),
});

export const coverLessons = school.table(
  "cover_lessons",
  {
    id: text("id").primaryKey(),
    lessonId: text("lesson_id"),
    classId: text("class_id"),
    lessonDate: date("lesson_date").notNull(),
    period: text("period"),
    activity: text("activity"),
    absentStaffId: text("absent_staff_id"),
    coverStaffId: text("cover_staff_id"),
  },
  (t) => [index("cover_date_idx").on(t.lessonDate)],
);

/** scale: cambridge | georgian | dp | other. Results on different scales are never averaged together. */
export const gradeSets = school.table("grade_sets", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  scale: text("scale").notNull().default("other"),
});

/** points: numeric value used for averages within one grade set; higher is better. */
export const gradeSetGrades = school.table(
  "grade_set_grades",
  { gradeSetId: text("grade_set_id").notNull(), grade: text("grade").notNull(), points: numeric("points", { mode: "number" }) },
  (t) => [primaryKey({ columns: [t.gradeSetId, t.grade] })],
);

/** A marksheet column for one class: "Summative 2". kind: summative | formative | other. */
export const assessments = school.table(
  "assessments",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    classId: text("class_id"),
    subjectId: text("subject_id"),
    kind: text("kind").notNull().default("other"),
    semester: text("semester"),
    gradeSetId: text("grade_set_id"),
    dueOn: date("due_on"),
    lockOn: date("lock_on"),
    signedOff: boolean("signed_off").notNull().default(false),
  },
  (t) => [index("assessments_class_idx").on(t.classId)],
);

export const results = school.table(
  "results",
  {
    id: text("id").primaryKey(),
    assessmentId: text("assessment_id").notNull(),
    studentId: text("student_id").notNull(),
    grade: text("grade"),
    points: numeric("points", { mode: "number" }),
    gradeSetId: text("grade_set_id"),
    enteredAt: timestamp("entered_at", { withTimezone: true }),
  },
  (t) => [index("results_assessment_idx").on(t.assessmentId), index("results_student_idx").on(t.studentId)],
);

export const resultComments = school.table("result_comments", {
  id: text("id").primaryKey(),
  studentId: text("student_id").notNull(),
  assessmentId: text("assessment_id"),
  subjectId: text("subject_id"),
  comment: text("comment").notNull(),
  authorStaffId: text("author_staff_id"),
  createdAt: timestamp("created_at", { withTimezone: true }),
});

/** category: positive | negative | neutral. */
export const behaviourEvents = school.table(
  "behaviour_events",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id").notNull(),
    eventDate: date("event_date").notNull(),
    typeName: text("type_name").notNull(),
    category: text("category").notNull().default("neutral"),
    points: integer("points"),
    staffId: text("staff_id"),
    classId: text("class_id"),
    comment: text("comment"),
  },
  (t) => [index("behaviour_student_date_idx").on(t.studentId, t.eventDate)],
);

export const detentions = school.table("detentions", {
  id: text("id").primaryKey(),
  studentId: text("student_id").notNull(),
  detentionDate: date("detention_date").notNull(),
  status: text("status"),
});
