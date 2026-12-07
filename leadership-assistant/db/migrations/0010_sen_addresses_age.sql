CREATE TABLE "bromcom_sen_student_needs" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_sen_students" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "school"."student_addresses" (
	"student_id" text PRIMARY KEY NOT NULL,
	"town" text,
	"locality" text,
	"street" text,
	"building" text,
	"street_name" text
);
--> statement-breakpoint
CREATE TABLE "school"."student_sen" (
	"id" text PRIMARY KEY NOT NULL,
	"student_id" text NOT NULL,
	"provision" text,
	"category" text,
	"broad_area" text,
	"starts_on" date,
	"ends_on" date,
	"review_on" date
);
--> statement-breakpoint
CREATE TABLE "school"."student_sen_needs" (
	"id" text PRIMARY KEY NOT NULL,
	"student_id" text NOT NULL,
	"need_type" text NOT NULL,
	"priority" text,
	"starts_on" date,
	"ends_on" date
);
--> statement-breakpoint
ALTER TABLE "school"."students" ADD COLUMN "gender" text;--> statement-breakpoint
ALTER TABLE "school"."students" ADD COLUMN "house" text;--> statement-breakpoint
ALTER TABLE "school"."students" ADD COLUMN "birth_month" text;--> statement-breakpoint
CREATE INDEX "bromcom_sen_student_needs_sync_run_idx" ON "bromcom_sen_student_needs" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_sen_students_sync_run_idx" ON "bromcom_sen_students" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "student_sen_student_idx" ON "school"."student_sen" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "student_sen_needs_student_idx" ON "school"."student_sen_needs" USING btree ("student_id");--> statement-breakpoint
-- run_query views (D62). students gains gender, house, year and month of birth, and age in whole years worked
-- out from the month of birth (it can read one year high during the birth month itself).
drop view if exists scoped.students;--> statement-breakpoint
create view scoped.students with (security_barrier = true) as
select s.id, s.full_name, s.first_name, s.last_name, s.year_group_id, s.tutor_group_id, s.on_roll, s.joined_on, s.left_on,
  s.gender, s.house, s.birth_month,
  case when s.birth_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then extract(year from age(current_date, to_date(s.birth_month || '-01', 'YYYY-MM-DD')))::int end as age_years
from school.students s
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss
where coalesce((ss.scope->>'all')::boolean, false) or s.id in (select jsonb_array_elements_text(ss.scope->'studentIds')) or exists (select 1 from school.class_students cs where cs.student_id = s.id and cs.class_id in (select jsonb_array_elements_text(ss.scope->'classIds')));--> statement-breakpoint
-- The SEN register is seen like other student data: students the user teaches, tutors or heads, or the whole school.
create view scoped.student_sen with (security_barrier = true) as
select x.*
from school.student_sen x
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss
where coalesce((ss.scope->>'all')::boolean, false) or x.student_id in (select jsonb_array_elements_text(ss.scope->'studentIds')) or exists (select 1 from school.class_students cs where cs.student_id = x.student_id and cs.class_id in (select jsonb_array_elements_text(ss.scope->'classIds')));--> statement-breakpoint
create view scoped.student_sen_needs with (security_barrier = true) as
select x.*
from school.student_sen_needs x
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss
where coalesce((ss.scope->>'all')::boolean, false) or x.student_id in (select jsonb_array_elements_text(ss.scope->'studentIds')) or exists (select 1 from school.class_students cs where cs.student_id = x.student_id and cs.class_id in (select jsonb_array_elements_text(ss.scope->'classIds')));--> statement-breakpoint
-- Addresses, street level, only with whole-school access (principal, senior leadership, admins).
create view scoped.student_addresses with (security_barrier = true) as
select a.*
from school.student_addresses a
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss
where coalesce((ss.scope->>'all')::boolean, false);--> statement-breakpoint
grant select on scoped.students, scoped.student_sen, scoped.student_sen_needs, scoped.student_addresses to assistant_reader;
