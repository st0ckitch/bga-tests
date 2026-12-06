CREATE TABLE "school"."session_marks" (
	"id" text PRIMARY KEY NOT NULL,
	"student_id" text NOT NULL,
	"group_id" text,
	"session_date" date NOT NULL,
	"session" text NOT NULL,
	"mark" text NOT NULL,
	"code" text,
	"reason" text
);
--> statement-breakpoint
ALTER TABLE "chat_turns" ADD COLUMN "period" jsonb;--> statement-breakpoint
ALTER TABLE "chats" ADD COLUMN "period" jsonb;--> statement-breakpoint
CREATE INDEX "session_marks_student_date_idx" ON "school"."session_marks" USING btree ("student_id","session_date");--> statement-breakpoint
CREATE INDEX "session_marks_date_idx" ON "school"."session_marks" USING btree ("session_date");--> statement-breakpoint
CREATE INDEX "attendance_date_idx" ON "school"."attendance_marks" USING btree ("lesson_date");--> statement-breakpoint
-- run_query view over the session marks (D59): a student's daily record follows the student (tutees, section or whole school).
create view scoped.session_marks with (security_barrier = true) as
select m.*
from school.session_marks m
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss
where coalesce((ss.scope->>'all')::boolean, false) or m.student_id in (select jsonb_array_elements_text(ss.scope->'studentIds'));--> statement-breakpoint
grant select on scoped.session_marks to assistant_reader;
