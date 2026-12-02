CREATE SCHEMA "school";
--> statement-breakpoint
CREATE TABLE "bromcom_assessment_assessment_collections" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_assessment_assessment_columns" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_assessment_comments" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_assessment_grade_set_grades" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_assessment_grade_set_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_assessment_grade_sets" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_assessment_marksheets" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_assessment_results" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_assessment_template_columns" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_assessment_templates" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_attendance_mark_subcodes" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_attendance_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_attendances" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_behaviour_event_records" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_behaviour_event_types" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_behaviour_events" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_calendars" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_marks" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_period_structures" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_staff_absences" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_staff_covers" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_student_attendance_by_week" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_student_detentions" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_student_event_record_totals" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_student_timetables" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_time_table" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_user_defined_fields" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_user_defined_fields_data" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_year_group_subject_classes" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_year_group_subject_students" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_year_group_subject_teachers" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"job" text NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"detail" jsonb
);
--> statement-breakpoint
CREATE TABLE "school"."assessments" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"class_id" text,
	"subject_id" text,
	"kind" text DEFAULT 'other' NOT NULL,
	"semester" text,
	"grade_set_id" text,
	"due_on" date,
	"lock_on" date,
	"signed_off" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "school"."attendance_marks" (
	"id" text PRIMARY KEY NOT NULL,
	"student_id" text NOT NULL,
	"class_id" text,
	"lesson_id" text,
	"lesson_date" date NOT NULL,
	"period" text,
	"mark" text NOT NULL,
	"code" text,
	"reason" text
);
--> statement-breakpoint
CREATE TABLE "school"."behaviour_events" (
	"id" text PRIMARY KEY NOT NULL,
	"student_id" text NOT NULL,
	"event_date" date NOT NULL,
	"type_name" text NOT NULL,
	"category" text DEFAULT 'neutral' NOT NULL,
	"points" integer,
	"staff_id" text,
	"class_id" text,
	"comment" text
);
--> statement-breakpoint
CREATE TABLE "school"."class_students" (
	"class_id" text NOT NULL,
	"student_id" text NOT NULL,
	CONSTRAINT "class_students_class_id_student_id_pk" PRIMARY KEY("class_id","student_id")
);
--> statement-breakpoint
CREATE TABLE "school"."class_teachers" (
	"class_id" text NOT NULL,
	"staff_id" text NOT NULL,
	CONSTRAINT "class_teachers_class_id_staff_id_pk" PRIMARY KEY("class_id","staff_id")
);
--> statement-breakpoint
CREATE TABLE "school"."classes" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"subject_id" text,
	"year_group_id" text
);
--> statement-breakpoint
CREATE TABLE "school"."cover_lessons" (
	"id" text PRIMARY KEY NOT NULL,
	"lesson_id" text,
	"class_id" text,
	"lesson_date" date NOT NULL,
	"period" text,
	"activity" text,
	"absent_staff_id" text,
	"cover_staff_id" text
);
--> statement-breakpoint
CREATE TABLE "school"."departments" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "school"."detentions" (
	"id" text PRIMARY KEY NOT NULL,
	"student_id" text NOT NULL,
	"detention_date" date NOT NULL,
	"status" text
);
--> statement-breakpoint
CREATE TABLE "school"."grade_set_grades" (
	"grade_set_id" text NOT NULL,
	"grade" text NOT NULL,
	"points" numeric,
	CONSTRAINT "grade_set_grades_grade_set_id_grade_pk" PRIMARY KEY("grade_set_id","grade")
);
--> statement-breakpoint
CREATE TABLE "school"."grade_sets" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"scale" text DEFAULT 'other' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "school"."lessons" (
	"id" text PRIMARY KEY NOT NULL,
	"class_id" text NOT NULL,
	"staff_id" text,
	"room" text,
	"lesson_date" date NOT NULL,
	"period" text NOT NULL,
	"starts_at" time,
	"ends_at" time
);
--> statement-breakpoint
CREATE TABLE "school"."result_comments" (
	"id" text PRIMARY KEY NOT NULL,
	"student_id" text NOT NULL,
	"assessment_id" text,
	"subject_id" text,
	"comment" text NOT NULL,
	"author_staff_id" text,
	"created_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "school"."results" (
	"id" text PRIMARY KEY NOT NULL,
	"assessment_id" text NOT NULL,
	"student_id" text NOT NULL,
	"grade" text,
	"points" numeric,
	"grade_set_id" text,
	"entered_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "school"."staff" (
	"id" text PRIMARY KEY NOT NULL,
	"full_name" text NOT NULL,
	"email" text
);
--> statement-breakpoint
CREATE TABLE "school"."staff_absences" (
	"id" text PRIMARY KEY NOT NULL,
	"staff_id" text NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"reason" text
);
--> statement-breakpoint
CREATE TABLE "school"."students" (
	"id" text PRIMARY KEY NOT NULL,
	"full_name" text NOT NULL,
	"first_name" text,
	"last_name" text,
	"year_group_id" text,
	"tutor_group_id" text,
	"on_roll" boolean DEFAULT true NOT NULL,
	"joined_on" date,
	"left_on" date
);
--> statement-breakpoint
CREATE TABLE "school"."subjects" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"department_id" text
);
--> statement-breakpoint
CREATE TABLE "school"."tutor_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"year_group_id" text,
	"tutor_staff_id" text
);
--> statement-breakpoint
CREATE TABLE "school"."year_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"section" text,
	"sort_order" integer
);
--> statement-breakpoint
CREATE INDEX "bromcom_assessment_assessment_collections_sync_run_idx" ON "bromcom_assessment_assessment_collections" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_assessment_assessment_columns_sync_run_idx" ON "bromcom_assessment_assessment_columns" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_assessment_comments_sync_run_idx" ON "bromcom_assessment_comments" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_assessment_grade_set_grades_sync_run_idx" ON "bromcom_assessment_grade_set_grades" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_assessment_grade_set_versions_sync_run_idx" ON "bromcom_assessment_grade_set_versions" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_assessment_grade_sets_sync_run_idx" ON "bromcom_assessment_grade_sets" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_assessment_marksheets_sync_run_idx" ON "bromcom_assessment_marksheets" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_assessment_results_sync_run_idx" ON "bromcom_assessment_results" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_assessment_template_columns_sync_run_idx" ON "bromcom_assessment_template_columns" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_assessment_templates_sync_run_idx" ON "bromcom_assessment_templates" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_attendance_mark_subcodes_sync_run_idx" ON "bromcom_attendance_mark_subcodes" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_attendance_sessions_sync_run_idx" ON "bromcom_attendance_sessions" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_attendances_sync_run_idx" ON "bromcom_attendances" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_behaviour_event_records_sync_run_idx" ON "bromcom_behaviour_event_records" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_behaviour_event_types_sync_run_idx" ON "bromcom_behaviour_event_types" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_behaviour_events_sync_run_idx" ON "bromcom_behaviour_events" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_calendars_sync_run_idx" ON "bromcom_calendars" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_marks_sync_run_idx" ON "bromcom_marks" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_period_structures_sync_run_idx" ON "bromcom_period_structures" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_staff_absences_sync_run_idx" ON "bromcom_staff_absences" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_staff_covers_sync_run_idx" ON "bromcom_staff_covers" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_student_attendance_by_week_sync_run_idx" ON "bromcom_student_attendance_by_week" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_student_detentions_sync_run_idx" ON "bromcom_student_detentions" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_student_event_record_totals_sync_run_idx" ON "bromcom_student_event_record_totals" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_student_timetables_sync_run_idx" ON "bromcom_student_timetables" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_time_table_sync_run_idx" ON "bromcom_time_table" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_user_defined_fields_sync_run_idx" ON "bromcom_user_defined_fields" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_user_defined_fields_data_sync_run_idx" ON "bromcom_user_defined_fields_data" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_year_group_subject_classes_sync_run_idx" ON "bromcom_year_group_subject_classes" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_year_group_subject_students_sync_run_idx" ON "bromcom_year_group_subject_students" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_year_group_subject_teachers_sync_run_idx" ON "bromcom_year_group_subject_teachers" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "sync_jobs_job_started_idx" ON "sync_jobs" USING btree ("job","started_at");--> statement-breakpoint
CREATE INDEX "assessments_class_idx" ON "school"."assessments" USING btree ("class_id");--> statement-breakpoint
CREATE INDEX "attendance_student_date_idx" ON "school"."attendance_marks" USING btree ("student_id","lesson_date");--> statement-breakpoint
CREATE INDEX "attendance_class_date_idx" ON "school"."attendance_marks" USING btree ("class_id","lesson_date");--> statement-breakpoint
CREATE INDEX "attendance_lesson_idx" ON "school"."attendance_marks" USING btree ("lesson_id");--> statement-breakpoint
CREATE INDEX "behaviour_student_date_idx" ON "school"."behaviour_events" USING btree ("student_id","event_date");--> statement-breakpoint
CREATE INDEX "class_students_student_idx" ON "school"."class_students" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "class_teachers_staff_idx" ON "school"."class_teachers" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX "classes_subject_idx" ON "school"."classes" USING btree ("subject_id");--> statement-breakpoint
CREATE INDEX "cover_date_idx" ON "school"."cover_lessons" USING btree ("lesson_date");--> statement-breakpoint
CREATE INDEX "lessons_date_idx" ON "school"."lessons" USING btree ("lesson_date");--> statement-breakpoint
CREATE INDEX "lessons_class_date_idx" ON "school"."lessons" USING btree ("class_id","lesson_date");--> statement-breakpoint
CREATE INDEX "lessons_staff_date_idx" ON "school"."lessons" USING btree ("staff_id","lesson_date");--> statement-breakpoint
CREATE INDEX "results_assessment_idx" ON "school"."results" USING btree ("assessment_id");--> statement-breakpoint
CREATE INDEX "results_student_idx" ON "school"."results" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "students_year_group_idx" ON "school"."students" USING btree ("year_group_id");--> statement-breakpoint
CREATE INDEX "students_tutor_group_idx" ON "school"."students" USING btree ("tutor_group_id");