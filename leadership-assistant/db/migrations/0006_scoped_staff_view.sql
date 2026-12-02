-- scoped.staff gains current / left_on / job_title / staff_type / is_supply (staff names and roles are not restricted).
drop view if exists scoped.staff;
create view scoped.staff with (security_barrier = true) as
select st.id, st.full_name, st.current, st.left_on, st.job_title, st.staff_type, st.is_supply
from school.staff st
cross join lateral (select scope from scope_ctl.session_scope where pid = pg_backend_pid()) ss;
grant select on scoped.staff to assistant_reader;
