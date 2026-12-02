/**
 * Build a user's data scope from their roles and the synced data (spec section 6). The scope is the
 * union over all roles. It is computed on the server for every question and passed to every data
 * function; the AI never sees or sets it.
 *
 * - teacher: classes they teach (from Bromcom class teachers / timetable)        -> derived from data
 * - tutor: full attendance and behaviour of their tutor group's students          -> derived from data
 * - hod: all classes, students and teachers of their subjects                     -> user_roles.scope {subjectIds | departmentIds}
 * - head_of_section: everything in their year groups                              -> user_roles.scope {yearGroupIds}
 * - slt, principal, admin: whole school                                           -> user_roles
 */
import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { appUsers, type Role, userRoles } from "@/db/schema";
import type { Scope } from "@/lib/data/types";

export interface ScopeInfo {
  scope: Scope;
  roles: Role[];
  staffId: string | null;
  staffName: string | null;
  classes: { id: string; name: string }[];
  tutorGroups: { id: string; name: string }[];
  subjects: { id: string; name: string }[];
  yearGroups: { id: string; name: string }[];
}

type RoleRow = { role: Role; scope: Record<string, unknown> };

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

async function rows<T>(db: Db, q: ReturnType<typeof sql>): Promise<T[]> {
  return (await db.execute(q)) as unknown as T[];
}

/** Roles stored for the app user linked to this staff member (admin-assigned or env). */
export async function storedRoles(db: Db, email: string | null, staffId: string | null): Promise<RoleRow[]> {
  if (!email && !staffId) return [];
  const where = email ? eq(appUsers.email, email.toLowerCase()) : eq(appUsers.bromcomStaffId, staffId!);
  return db
    .select({ role: userRoles.role, scope: userRoles.scope })
    .from(userRoles)
    .innerJoin(appUsers, eq(appUsers.id, userRoles.userId))
    .where(where);
}

export async function buildScope(db: Db, input: { staffId: string | null; roles: RoleRow[] }): Promise<ScopeInfo> {
  const { staffId } = input;
  const roles = new Set<Role>(input.roles.map((r) => r.role));
  const whole = roles.has("slt") || roles.has("principal") || roles.has("admin");

  const classIds = new Set<string>();
  const studentIds = new Set<string>();
  const staffIds = new Set<string>(staffId ? [staffId] : []);
  let tutorGroups: { id: string; name: string }[] = [];
  let staffName: string | null = null;

  if (staffId) {
    const [st] = await rows<{ full_name: string }>(db, sql`select full_name from school.staff where id = ${staffId}`);
    staffName = st?.full_name ?? null;
    const taught = await rows<{ class_id: string }>(db, sql`select class_id from school.class_teachers where staff_id = ${staffId}`);
    if (taught.length) roles.add("teacher");
    taught.forEach((r) => classIds.add(r.class_id));
    tutorGroups = await rows(db, sql`select id, name from school.tutor_groups where tutor_staff_id = ${staffId} order by name`);
    if (tutorGroups.length) {
      roles.add("tutor");
      const tg = tutorGroups.map((t) => t.id);
      (await rows<{ id: string }>(db, sql`select id from school.students where on_roll and tutor_group_id in (select jsonb_array_elements_text(${JSON.stringify(tg)}::jsonb))`)).forEach((r) =>
        studentIds.add(r.id),
      );
    }
  }

  const subjectIds = new Set<string>();
  const yearGroupIds = new Set<string>();
  for (const r of input.roles) {
    if (r.role === "hod") {
      strList(r.scope.subjectIds).forEach((s) => subjectIds.add(s));
      const depts = strList(r.scope.departmentIds);
      if (depts.length) {
        (await rows<{ id: string }>(db, sql`select id from school.subjects where department_id in (select jsonb_array_elements_text(${JSON.stringify(depts)}::jsonb))`)).forEach((s) =>
          subjectIds.add(s.id),
        );
      }
    }
    if (r.role === "head_of_section") strList(r.scope.yearGroupIds).forEach((y) => yearGroupIds.add(y));
  }
  if (subjectIds.size) {
    const list = JSON.stringify([...subjectIds]);
    (await rows<{ id: string }>(db, sql`select id from school.classes where subject_id in (select jsonb_array_elements_text(${list}::jsonb))`)).forEach((c) => classIds.add(c.id));
  }
  if (yearGroupIds.size) {
    const list = JSON.stringify([...yearGroupIds]);
    (await rows<{ id: string }>(db, sql`select id from school.classes where year_group_id in (select jsonb_array_elements_text(${list}::jsonb))`)).forEach((c) => classIds.add(c.id));
    (await rows<{ id: string }>(db, sql`select id from school.students where on_roll and year_group_id in (select jsonb_array_elements_text(${list}::jsonb))`)).forEach((s) =>
      studentIds.add(s.id),
    );
  }
  // HoDs and heads of section see staff data for the teachers of their classes.
  if (subjectIds.size || yearGroupIds.size) {
    const list = JSON.stringify([...classIds]);
    (await rows<{ staff_id: string }>(db, sql`select distinct staff_id from school.class_teachers where class_id in (select jsonb_array_elements_text(${list}::jsonb))`)).forEach((s) =>
      staffIds.add(s.staff_id),
    );
  }

  const classList = JSON.stringify([...classIds]);
  const classes = whole
    ? []
    : await rows<{ id: string; name: string }>(db, sql`select id, name from school.classes where id in (select jsonb_array_elements_text(${classList}::jsonb)) order by name`);
  const subjects = subjectIds.size
    ? await rows<{ id: string; name: string }>(db, sql`select id, name from school.subjects where id in (select jsonb_array_elements_text(${JSON.stringify([...subjectIds])}::jsonb)) order by name`)
    : [];
  const yearGroups = yearGroupIds.size
    ? await rows<{ id: string; name: string }>(db, sql`select id, name from school.year_groups where id in (select jsonb_array_elements_text(${JSON.stringify([...yearGroupIds])}::jsonb)) order by name`)
    : [];

  return {
    scope: whole ? { all: true } : { classIds: [...classIds], studentIds: [...studentIds], staffIds: [...staffIds] },
    roles: [...roles],
    staffId,
    staffName,
    classes,
    tutorGroups,
    subjects,
    yearGroups,
  };
}

/** One paragraph for the system prompt. Names only, no data. */
export function describeScope(s: ScopeInfo): string {
  if (s.scope.all) return `Access: whole school (${s.roles.join(", ")}).`;
  const parts: string[] = [];
  if (s.classes.length) parts.push(`classes: ${s.classes.map((c) => `${c.name} (id ${c.id})`).join("; ")}`);
  if (s.tutorGroups.length) parts.push(`tutor group: ${s.tutorGroups.map((t) => t.name).join(", ")} (full attendance and behaviour)`);
  if (s.subjects.length) parts.push(`head of department for: ${s.subjects.map((x) => x.name).join(", ")}`);
  if (s.yearGroups.length) parts.push(`head of section for: ${s.yearGroups.map((y) => y.name).join(", ")}`);
  if (!parts.length) return "Access: none. This user is not linked to any classes; every data tool will return no access.";
  return `Access (${s.roles.join(", ")}): ${parts.join(". ")}.`;
}
