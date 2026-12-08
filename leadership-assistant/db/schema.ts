import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { Period } from "@/lib/ai/period";

/* ------------------------------------------------------------------------------------------------
 * Raw Bromcom tables.
 * One table per entity, Bromcom ID as primary key, the full row as jsonb, synced_at, upsert on sync.
 * Rows are stored as jsonb on purpose: the spec forbids inventing column names, and the real column
 * lists are read from the sandbox (`npm run bromcom:inspect`). Typed views over these tables are
 * added in phase 2 once the columns are confirmed. See DECISIONS.md D3.
 * ---------------------------------------------------------------------------------------------- */
function rawTable(name: string) {
  return pgTable(
    name,
    {
      /** Bromcom primary key value(s); composite keys are joined with "|". */
      id: text("id").primaryKey(),
      data: jsonb("data").$type<Record<string, unknown>>().notNull(),
      syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
      syncRunId: integer("sync_run_id").notNull(),
    },
    (t) => [index(`${name}_sync_run_idx`).on(t.syncRunId)],
  );
}

// People and structure (phase 1)
export const bromcomStudents = rawTable("bromcom_students");
export const bromcomStudentFlatView = rawTable("bromcom_student_flat_view");
export const bromcomStudentCurrentClass = rawTable("bromcom_student_current_class");
export const bromcomStaff = rawTable("bromcom_staff");
export const bromcomStaffFlatView = rawTable("bromcom_staff_flat_view");
export const bromcomYearGroups = rawTable("bromcom_year_groups");
export const bromcomClasses = rawTable("bromcom_classes");
export const bromcomSubjectClasses = rawTable("bromcom_subject_classes");
export const bromcomSubjects = rawTable("bromcom_subjects");
export const bromcomDepartments = rawTable("bromcom_departments");
export const bromcomDepartmentTeachers = rawTable("bromcom_department_teachers");
export const bromcomCollectionExecutives = rawTable("bromcom_collection_executives");
export const bromcomUsers = rawTable("bromcom_users");
export const bromcomUserRoles = rawTable("bromcom_user_roles");
export const bromcomYearGroupSubjectClasses = rawTable("bromcom_year_group_subject_classes");
export const bromcomYearGroupSubjectStudents = rawTable("bromcom_year_group_subject_students");
export const bromcomYearGroupSubjectTeachers = rawTable("bromcom_year_group_subject_teachers");
// SEN register (D62)
export const bromcomSenStudents = rawTable("bromcom_sen_students");
export const bromcomSenStudentNeeds = rawTable("bromcom_sen_student_needs");

// Timetable and cover (phase 2)
export const bromcomTimeTable = rawTable("bromcom_time_table");
export const bromcomStudentTimetables = rawTable("bromcom_student_timetables");
export const bromcomPeriodStructures = rawTable("bromcom_period_structures");
export const bromcomCalendars = rawTable("bromcom_calendars");
export const bromcomStaffCovers = rawTable("bromcom_staff_covers");
export const bromcomStaffAbsences = rawTable("bromcom_staff_absences");

// Attendance (phase 2)
export const bromcomAttendances = rawTable("bromcom_attendances");
export const bromcomAttendanceSessions = rawTable("bromcom_attendance_sessions");
export const bromcomAttendanceMarkSubcodes = rawTable("bromcom_attendance_mark_subcodes");
export const bromcomStudentAttendanceByWeek = rawTable("bromcom_student_attendance_by_week");
export const bromcomMarks = rawTable("bromcom_marks");

// Assessment (phase 2)
export const bromcomAssessmentMarksheets = rawTable("bromcom_assessment_marksheets");
export const bromcomAssessmentResults = rawTable("bromcom_assessment_results");
export const bromcomAssessmentGradeSets = rawTable("bromcom_assessment_grade_sets");
export const bromcomAssessmentGradeSetGrades = rawTable("bromcom_assessment_grade_set_grades");
export const bromcomAssessmentComments = rawTable("bromcom_assessment_comments");
export const bromcomAssessmentTemplates = rawTable("bromcom_assessment_templates");
export const bromcomAssessmentGradeSetVersions = rawTable("bromcom_assessment_grade_set_versions");
export const bromcomAssessmentAssessmentColumns = rawTable("bromcom_assessment_assessment_columns");
export const bromcomAssessmentAssessmentCollections = rawTable("bromcom_assessment_assessment_collections");
export const bromcomAssessmentTemplateColumns = rawTable("bromcom_assessment_template_columns");

// Behaviour (phase 2)
export const bromcomBehaviourEventRecords = rawTable("bromcom_behaviour_event_records");
export const bromcomBehaviourEvents = rawTable("bromcom_behaviour_events");
export const bromcomBehaviourEventTypes = rawTable("bromcom_behaviour_event_types");
export const bromcomStudentEventRecordTotals = rawTable("bromcom_student_event_record_totals");
export const bromcomBehaviourEventCategories = rawTable("bromcom_behaviour_event_categories");
export const bromcomBehaviourEventGroups = rawTable("bromcom_behaviour_event_groups");
export const bromcomStudentDetentions = rawTable("bromcom_student_detentions");

// Custom fields (phase 2)
export const bromcomUserDefinedFields = rawTable("bromcom_user_defined_fields");
export const bromcomUserDefinedFieldsData = rawTable("bromcom_user_defined_fields_data");

export type RawTable = ReturnType<typeof rawTable>;

/* ------------------------------------------------------------------------------------------------
 * Sync bookkeeping
 * ---------------------------------------------------------------------------------------------- */
export const syncRuns = pgTable(
  "sync_runs",
  {
    id: serial("id").primaryKey(),
    entity: text("entity").notNull(),
    groupName: text("group_name").notNull(),
    mode: text("mode").notNull(), // full | incremental
    status: text("status").notNull(), // running | success | failed
    schoolId: text("school_id").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    pages: integer("pages").notNull().default(0),
    rowsFetched: integer("rows_fetched").notNull().default(0),
    rowsUpserted: integer("rows_upserted").notNull().default(0),
    rowsDeleted: integer("rows_deleted").notNull().default(0),
    keyFields: jsonb("key_fields").$type<string[]>(),
    columns: jsonb("columns").$type<string[]>(),
    warning: text("warning"),
    error: text("error"),
  },
  (t) => [index("sync_runs_entity_started_idx").on(t.entity, t.startedAt)],
);

/** Every Bromcom API call: endpoint, filter, rows, duration. Never the secret. */
/** One row per scheduled job run (nightly, attendance-recent, ...). Also prevents overlapping runs. */
export const syncJobs = pgTable(
  "sync_jobs",
  {
    id: serial("id").primaryKey(),
    job: text("job").notNull(),
    status: text("status").notNull(), // running | success | partial | failed
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    detail: jsonb("detail").$type<Record<string, unknown>>(),
  },
  (t) => [index("sync_jobs_job_started_idx").on(t.job, t.startedAt)],
);

export const bromcomCallLog = pgTable(
  "bromcom_call_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    syncRunId: integer("sync_run_id"),
    endpoint: text("endpoint").notNull(),
    filter: text("filter").notNull(),
    page: integer("page").notNull(),
    rows: integer("rows").notNull(),
    durationMs: integer("duration_ms").notNull(),
    status: integer("status"),
    attempt: integer("attempt").notNull(),
    error: text("error"),
  },
  (t) => [index("bromcom_call_log_at_idx").on(t.at)],
);

/* ------------------------------------------------------------------------------------------------
 * App users and roles
 * ---------------------------------------------------------------------------------------------- */
export const roleEnum = pgEnum("role", ["teacher", "tutor", "hod", "head_of_section", "slt", "principal", "admin"]);
export type Role = (typeof roleEnum.enumValues)[number];

export const appUsers = pgTable("app_users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(), // always lower-case
  name: text("name"),
  /** Bromcom staff primary key, matched on first login. */
  bromcomStaffId: text("bromcom_staff_id"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  /** Access turned off on the Users page (D61). Unlike `active`, sign-in never turns it back on. */
  blockedAt: timestamp("blocked_at", { withTimezone: true }),
  blockedBy: text("blocked_by"),
});

export const userRoles = pgTable(
  "user_roles",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    role: roleEnum("role").notNull(),
    /** Role-specific scope, e.g. {"departmentIds": [...]} for a HoD. Built from synced data in phase 3. */
    scope: jsonb("scope").$type<Record<string, unknown>>().notNull().default({}),
    /** Where the role came from: bromcom (derived), admin (admin page), env (ADMIN_EMAILS). */
    source: text("source").notNull(),
  },
  (t) => [uniqueIndex("user_roles_user_role_idx").on(t.userId, t.role)],
);

/** Every change made on the Users page (D61): who changed whose access, when, and what. */
export const adminChanges = pgTable(
  "admin_changes",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    adminEmail: text("admin_email").notNull(),
    userEmail: text("user_email").notNull(),
    /** add_user | grant | revoke | change_scope | link | block | unblock */
    action: text("action").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [index("admin_changes_at_idx").on(t.at), index("admin_changes_user_idx").on(t.userEmail, t.at)],
);

/* ------------------------------------------------------------------------------------------------
 * Chat and audit (phase 3)
 * ---------------------------------------------------------------------------------------------- */
/** A conversation. Private to its user (owner_email); admins see questions only through the audit log. */
export const chats = pgTable(
  "chats",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerEmail: text("owner_email").notNull(),
    title: text("title").notNull(),
    /** The period the chat is about (DECISIONS.md D58): the default date range for every question. */
    period: jsonb("period").$type<Period>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("chats_owner_updated_idx").on(t.ownerEmail, t.updatedAt)],
);

/**
 * One question and its answer. `display` holds what the UI renders besides text (tables, charts,
 * the "How I got this" line); `dataNote` is the compact record of tools used, replayed as text in
 * later turns so follow-up questions keep their context.
 */
export const chatTurns = pgTable(
  "chat_turns",
  {
    id: serial("id").primaryKey(),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    answer: text("answer").notNull().default(""),
    display: jsonb("display").$type<unknown[]>().notNull().default([]),
    dataNote: text("data_note").notNull().default(""),
    /** The chat's period when this question was asked, so a later change of period is visible in the history. */
    period: jsonb("period").$type<Period>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("chat_turns_chat_idx").on(t.chatId, t.id)],
);

/** Audit log (spec section 8): user, time, question, tools with parameters, row counts, cost. Kept 12 months. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    userEmail: text("user_email").notNull(),
    viewAs: text("view_as"),
    chatId: uuid("chat_id"),
    question: text("question").notNull(),
    tools: jsonb("tools").$type<{ name: string; input: unknown; rows?: number; error?: string }[]>().notNull().default([]),
    model: text("model"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    costUsd: numeric("cost_usd", { precision: 10, scale: 5, mode: "number" }).notNull().default(0),
    durationMs: integer("duration_ms"),
    outcome: text("outcome").notNull(), // answered | refused | limited | error | exported (a PDF download, D63)
    error: text("error"),
  },
  (t) => [index("audit_log_at_idx").on(t.at), index("audit_log_user_at_idx").on(t.userEmail, t.at)],
);
