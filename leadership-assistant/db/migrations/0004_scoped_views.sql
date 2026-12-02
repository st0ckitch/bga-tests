-- Read-only, scope-filtered views for the run_query tool (lib/data/query.ts, DECISIONS.md D39).
-- run_query writes the user's scope into scope_ctl.session_scope for its own connection (keyed by
-- backend pid, inside a transaction that is always rolled back), switches to the assistant_reader
-- role and runs one SELECT with search_path = scoped. That role can read only these views; it cannot
-- read school.* or raw tables, and cannot change its scope row. No scope row = no rows.
create schema if not exists scope_ctl;
create table if not exists scope_ctl.session_scope (pid integer primary key, scope jsonb not null, at timestamptz not null default now());
create schema if not exists scoped;

create view scoped.students with (security_barrier = true) as
select s.id, s.full_name, s.first_name, s.last_name, s.year_group_id, s.tutor_group_id, s.on_roll, s.joined_on, s.left_on
from school.students s
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss
where coalesce((ss.scope->>'all')::boolean, false) or s.id in (select jsonb_array_elements_text(ss.scope->'studentIds')) or exists (select 1 from school.class_students cs where cs.student_id = s.id and cs.class_id in (select jsonb_array_elements_text(ss.scope->'classIds')));

create view scoped.staff with (security_barrier = true) as
select st.id, st.full_name
from school.staff st
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss;

create view scoped.year_groups with (security_barrier = true) as
select y.*
from school.year_groups y
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss;

create view scoped.tutor_groups with (security_barrier = true) as
select t.*
from school.tutor_groups t
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss;

create view scoped.departments with (security_barrier = true) as
select d.*
from school.departments d
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss;

create view scoped.subjects with (security_barrier = true) as
select x.*
from school.subjects x
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss;

create view scoped.classes with (security_barrier = true) as
select c.*
from school.classes c
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss;

create view scoped.class_teachers with (security_barrier = true) as
select ct.*
from school.class_teachers ct
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss;

create view scoped.grade_sets with (security_barrier = true) as
select g.*
from school.grade_sets g
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss;

create view scoped.grade_set_grades with (security_barrier = true) as
select g.*
from school.grade_set_grades g
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss;

create view scoped.assessments with (security_barrier = true) as
select a.*
from school.assessments a
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss;

create view scoped.class_students with (security_barrier = true) as
select cs.*
from school.class_students cs
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss
where coalesce((ss.scope->>'all')::boolean, false) or cs.class_id in (select jsonb_array_elements_text(ss.scope->'classIds')) or cs.student_id in (select jsonb_array_elements_text(ss.scope->'studentIds'));

create view scoped.lessons with (security_barrier = true) as
select l.*
from school.lessons l
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss
where coalesce((ss.scope->>'all')::boolean, false) or l.class_id in (select jsonb_array_elements_text(ss.scope->'classIds')) or l.staff_id in (select jsonb_array_elements_text(ss.scope->'staffIds'));

create view scoped.attendance_marks with (security_barrier = true) as
select a.*
from school.attendance_marks a
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss
where coalesce((ss.scope->>'all')::boolean, false) or a.class_id in (select jsonb_array_elements_text(ss.scope->'classIds')) or a.student_id in (select jsonb_array_elements_text(ss.scope->'studentIds'));

create view scoped.results with (security_barrier = true) as
select r.*
from school.results r left join school.assessments a on a.id = r.assessment_id
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss
where coalesce((ss.scope->>'all')::boolean, false) or a.class_id in (select jsonb_array_elements_text(ss.scope->'classIds')) or r.student_id in (select jsonb_array_elements_text(ss.scope->'studentIds'));

create view scoped.result_comments with (security_barrier = true) as
select rc.*
from school.result_comments rc left join school.assessments a on a.id = rc.assessment_id
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss
where coalesce((ss.scope->>'all')::boolean, false) or a.class_id in (select jsonb_array_elements_text(ss.scope->'classIds')) or rc.student_id in (select jsonb_array_elements_text(ss.scope->'studentIds'));

create view scoped.behaviour_events with (security_barrier = true) as
select b.*
from school.behaviour_events b
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss
where coalesce((ss.scope->>'all')::boolean, false) or b.class_id in (select jsonb_array_elements_text(ss.scope->'classIds')) or b.student_id in (select jsonb_array_elements_text(ss.scope->'studentIds'));

create view scoped.detentions with (security_barrier = true) as
select d.*
from school.detentions d
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss
where coalesce((ss.scope->>'all')::boolean, false) or d.student_id in (select jsonb_array_elements_text(ss.scope->'studentIds')) or exists (select 1 from school.class_students cs where cs.student_id = d.student_id and cs.class_id in (select jsonb_array_elements_text(ss.scope->'classIds')));

create view scoped.cover_lessons with (security_barrier = true) as
select cl.*
from school.cover_lessons cl
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss
where coalesce((ss.scope->>'all')::boolean, false) or cl.absent_staff_id in (select jsonb_array_elements_text(ss.scope->'staffIds')) or cl.cover_staff_id in (select jsonb_array_elements_text(ss.scope->'staffIds'));

create view scoped.staff_absences with (security_barrier = true) as
select sa.*
from school.staff_absences sa
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss
where coalesce((ss.scope->>'all')::boolean, false) or sa.staff_id in (select jsonb_array_elements_text(ss.scope->'staffIds'));


do $$ begin
  if not exists (select from pg_roles where rolname = 'assistant_reader') then
    create role assistant_reader nologin;
  end if;
end $$;
grant assistant_reader to current_user;
revoke all on schema scope_ctl from public;
grant usage on schema scoped to assistant_reader;
grant select on all tables in schema scoped to assistant_reader;
