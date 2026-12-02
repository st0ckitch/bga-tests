CREATE TYPE "public"."role" AS ENUM('teacher', 'tutor', 'hod', 'head_of_section', 'slt', 'principal', 'admin');--> statement-breakpoint
CREATE TABLE "app_users" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"bromcom_staff_id" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_login_at" timestamp with time zone,
	CONSTRAINT "app_users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "bromcom_call_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer,
	"endpoint" text NOT NULL,
	"filter" text NOT NULL,
	"page" integer NOT NULL,
	"rows" integer NOT NULL,
	"duration_ms" integer NOT NULL,
	"status" integer,
	"attempt" integer NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "bromcom_classes" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_collection_executives" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_department_teachers" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_departments" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_staff" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_staff_flat_view" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_student_current_class" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_student_flat_view" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_students" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_subject_classes" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_subjects" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_user_roles" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_users" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_year_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"entity" text NOT NULL,
	"group_name" text NOT NULL,
	"mode" text NOT NULL,
	"status" text NOT NULL,
	"school_id" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"pages" integer DEFAULT 0 NOT NULL,
	"rows_fetched" integer DEFAULT 0 NOT NULL,
	"rows_upserted" integer DEFAULT 0 NOT NULL,
	"rows_deleted" integer DEFAULT 0 NOT NULL,
	"key_fields" jsonb,
	"columns" jsonb,
	"warning" text,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "user_roles" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"role" "role" NOT NULL,
	"scope" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_app_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bromcom_call_log_at_idx" ON "bromcom_call_log" USING btree ("at");--> statement-breakpoint
CREATE INDEX "bromcom_classes_sync_run_idx" ON "bromcom_classes" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_collection_executives_sync_run_idx" ON "bromcom_collection_executives" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_department_teachers_sync_run_idx" ON "bromcom_department_teachers" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_departments_sync_run_idx" ON "bromcom_departments" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_staff_sync_run_idx" ON "bromcom_staff" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_staff_flat_view_sync_run_idx" ON "bromcom_staff_flat_view" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_student_current_class_sync_run_idx" ON "bromcom_student_current_class" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_student_flat_view_sync_run_idx" ON "bromcom_student_flat_view" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_students_sync_run_idx" ON "bromcom_students" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_subject_classes_sync_run_idx" ON "bromcom_subject_classes" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_subjects_sync_run_idx" ON "bromcom_subjects" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_user_roles_sync_run_idx" ON "bromcom_user_roles" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_users_sync_run_idx" ON "bromcom_users" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_year_groups_sync_run_idx" ON "bromcom_year_groups" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "sync_runs_entity_started_idx" ON "sync_runs" USING btree ("entity","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "user_roles_user_role_idx" ON "user_roles" USING btree ("user_id","role");