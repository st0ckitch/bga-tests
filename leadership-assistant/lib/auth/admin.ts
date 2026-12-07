/**
 * The Users page (DECISIONS.md D61): app users, the leadership roles an admin gives, manual links to
 * Bromcom staff records, and turning access off. Admin itself stays in ADMIN_EMAILS (Railway), so
 * nobody can make themselves or anyone else an admin from the app. Every change is logged in
 * admin_changes.
 */
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { adminChanges, appUsers, type Role, userRoles } from "@/db/schema";
import { isAllowedEmail, normalizeEmail, parseAdminEmails } from "./domain";
import { matchStaffByEmail } from "./users";

/** Roles an admin can give here. Teacher and tutor come from Bromcom; admin from ADMIN_EMAILS. */
export const GRANTABLE_ROLES = ["principal", "slt", "head_of_section", "hod"] as const;
export type GrantableRole = (typeof GRANTABLE_ROLES)[number];

export interface RoleScope {
  departmentIds?: string[];
  subjectIds?: string[];
  yearGroupIds?: string[];
}

export interface RoleGrant {
  role: GrantableRole;
  scope: RoleScope;
}

/** A change that cannot be made; the message is shown on the page as it is. */
export class AdminInputError extends Error {}

export interface StoredRole {
  role: Role;
  source: string;
  scope: Record<string, unknown>;
}

export interface AdminUser {
  id: number;
  email: string;
  name: string | null;
  /** False when sign-in is refused: blocked here, or the linked staff record left Bromcom. */
  active: boolean;
  blockedAt: Date | null;
  blockedBy: string | null;
  staffId: string | null;
  staffName: string | null;
  /** False when the linked staff record has left the school. */
  staffCurrent: boolean | null;
  createdAt: Date;
  lastLoginAt: Date | null;
  roles: StoredRole[];
  /** From Bromcom, for the linked staff record. */
  classesTaught: number;
  tutorGroups: string[];
  /** Named in ADMIN_EMAILS: an admin, who cannot be blocked here. */
  envAdmin: boolean;
}

export interface AdminChange {
  id: number;
  at: Date;
  adminEmail: string;
  userEmail: string;
  action: string;
  detail: Record<string, unknown>;
}

type Row = Record<string, unknown>;
const date = (v: unknown): Date | null => (v === null || v === undefined ? null : v instanceof Date ? v : new Date(String(v)));

function toUser(r: Row, admins: Set<string>): AdminUser {
  const email = String(r.email);
  return {
    id: Number(r.id),
    email,
    name: (r.name as string | null) ?? null,
    active: r.active === true && !r.blocked_at,
    blockedAt: date(r.blocked_at),
    blockedBy: (r.blocked_by as string | null) ?? null,
    staffId: (r.bromcom_staff_id as string | null) ?? null,
    staffName: (r.full_name as string | null) ?? null,
    staffCurrent: r.bromcom_staff_id && r.full_name !== null ? r.current === true : null,
    createdAt: date(r.created_at)!,
    lastLoginAt: date(r.last_login_at),
    roles: (r.roles as StoredRole[]) ?? [],
    classesTaught: Number(r.classes_taught ?? 0),
    tutorGroups: (r.tutor_groups as string[]) ?? [],
    envAdmin: admins.has(email),
  };
}

const USERS = sql`
  select u.id, u.email, u.name, u.active, u.blocked_at, u.blocked_by, u.bromcom_staff_id, s.full_name, s.current, u.created_at, u.last_login_at,
    coalesce((select jsonb_agg(jsonb_build_object('role', r.role, 'source', r.source, 'scope', r.scope) order by r.role) from user_roles r where r.user_id = u.id), '[]'::jsonb) as roles,
    (select count(*)::int from school.class_teachers ct where ct.staff_id = u.bromcom_staff_id) as classes_taught,
    coalesce((select jsonb_agg(t.name order by t.name) from school.tutor_groups t where t.tutor_staff_id = u.bromcom_staff_id), '[]'::jsonb) as tutor_groups
  from app_users u left join school.staff s on s.id = u.bromcom_staff_id`;

export async function listUsers(db: Db, adminEmailsEnv: string | undefined = process.env.ADMIN_EMAILS): Promise<AdminUser[]> {
  const admins = parseAdminEmails(adminEmailsEnv);
  const rows = (await db.execute(sql`${USERS} order by u.email`)) as unknown as Row[];
  return rows.map((r) => toUser(r, admins));
}

export async function getUser(db: Db, id: number, adminEmailsEnv: string | undefined = process.env.ADMIN_EMAILS): Promise<AdminUser | null> {
  const rows = (await db.execute(sql`${USERS} where u.id = ${id}`)) as unknown as Row[];
  return rows[0] ? toUser(rows[0], parseAdminEmails(adminEmailsEnv)) : null;
}

async function log(db: Db, adminEmail: string, userEmail: string, action: string, detail: Record<string, unknown> = {}) {
  await db.insert(adminChanges).values({ adminEmail, userEmail, action, detail });
}

async function userOrThrow(db: Db, id: number) {
  const [u] = await db.select().from(appUsers).where(eq(appUsers.id, id));
  if (!u) throw new AdminInputError("That person is not in the app.");
  return u;
}

/**
 * Add someone before their first sign-in, so roles can be given in advance. Their Bromcom staff
 * record is linked now when exactly one record has their address, else at sign-in as usual.
 */
export async function addUser(db: Db, actor: string, emailInput: string): Promise<{ id: number; created: boolean; linked: boolean }> {
  const email = normalizeEmail(emailInput);
  if (!isAllowedEmail(email)) throw new AdminInputError("Only @bga.ge addresses, or addresses named in ALLOWED_EMAILS, can sign in.");
  const [existing] = await db.select().from(appUsers).where(eq(appUsers.email, email));
  if (existing) return { id: existing.id, created: false, linked: !!existing.bromcomStaffId };
  const staffId = await matchStaffByEmail(db, email);
  const [created] = await db.insert(appUsers).values({ email, bromcomStaffId: staffId }).onConflictDoNothing().returning();
  if (!created) {
    const [again] = await db.select().from(appUsers).where(eq(appUsers.email, email));
    return { id: again.id, created: false, linked: !!again.bromcomStaffId };
  }
  await log(db, actor, email, "add_user", staffId ? { staffId } : {});
  return { id: created.id, created: true, linked: !!staffId };
}

const uniqSorted = (ids: unknown): string[] => [...new Set((Array.isArray(ids) ? ids : []).map(String).filter(Boolean))].sort();

/** Keep only ids that exist in the model table. */
async function existing(db: Db, table: "departments" | "subjects" | "year_groups", ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const rows = (await db.execute(
    sql`select id from ${sql.raw(`school.${table}`)} where id in (select jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)) order by id`,
  )) as unknown as { id: string }[];
  return rows.map((r) => r.id);
}

/** The scope stored for a role: sorted, existing ids only; an error when a role needs ids and has none. */
async function normalise(db: Db, g: RoleGrant): Promise<Record<string, string[]>> {
  if (g.role === "hod") {
    const departmentIds = await existing(db, "departments", uniqSorted(g.scope.departmentIds));
    const subjectIds = await existing(db, "subjects", uniqSorted(g.scope.subjectIds));
    if (!departmentIds.length && !subjectIds.length) throw new AdminInputError("Pick at least one department or subject for a head of department.");
    return { ...(departmentIds.length ? { departmentIds } : {}), ...(subjectIds.length ? { subjectIds } : {}) };
  }
  if (g.role === "head_of_section") {
    const yearGroupIds = await existing(db, "year_groups", uniqSorted(g.scope.yearGroupIds));
    if (!yearGroupIds.length) throw new AdminInputError("Pick at least one year group for a head of section.");
    return { yearGroupIds };
  }
  return {};
}

const sameScope = (a: Record<string, unknown>, b: Record<string, unknown>) => {
  const norm = (s: Record<string, unknown>) => JSON.stringify(Object.keys(s).sort().map((k) => [k, uniqSorted(s[k])]));
  return norm(a) === norm(b);
};

/**
 * Set a person's leadership roles to exactly `grants`: roles not listed are taken away, listed ones
 * are added or have their scope updated. Teacher, tutor and admin are never touched here.
 */
export async function saveRoles(db: Db, actor: string, userId: number, grants: RoleGrant[]): Promise<{ added: Role[]; removed: Role[]; changed: Role[] }> {
  const user = await userOrThrow(db, userId);
  const wanted = new Map<GrantableRole, Record<string, string[]>>();
  for (const g of grants) {
    if (!GRANTABLE_ROLES.includes(g.role)) throw new AdminInputError(`The ${g.role} role cannot be given here.`);
    wanted.set(g.role, await normalise(db, g));
  }
  const current = await db
    .select({ role: userRoles.role, scope: userRoles.scope })
    .from(userRoles)
    .where(and(eq(userRoles.userId, userId), inArray(userRoles.role, [...GRANTABLE_ROLES])));
  const have = new Map(current.map((r) => [r.role, r.scope]));
  const added: Role[] = [];
  const removed: Role[] = [];
  const changed: Role[] = [];

  await db.transaction(async (tx) => {
    for (const [role, scope] of wanted) {
      const before = have.get(role);
      if (!before) {
        await tx.insert(userRoles).values({ userId, role, scope, source: "admin" });
        added.push(role);
        await log(tx as unknown as Db, actor, user.email, "grant", { role, scope });
      } else if (!sameScope(before, scope)) {
        await tx.update(userRoles).set({ scope, source: "admin" }).where(and(eq(userRoles.userId, userId), eq(userRoles.role, role)));
        changed.push(role);
        await log(tx as unknown as Db, actor, user.email, "change_scope", { role, from: before, to: scope });
      }
    }
    for (const [role, scope] of have) {
      if (wanted.has(role as GrantableRole)) continue;
      await tx.delete(userRoles).where(and(eq(userRoles.userId, userId), eq(userRoles.role, role)));
      removed.push(role);
      await log(tx as unknown as Db, actor, user.email, "revoke", { role, scope });
    }
  });
  return { added, removed, changed };
}

/**
 * Link a person to a Bromcom staff record by hand, when their address matches none or several.
 * The link decides which classes and tutor group count as theirs, so one record has one person.
 */
export async function linkStaff(db: Db, actor: string, userId: number, staffId: string): Promise<void> {
  const user = await userOrThrow(db, userId);
  const [staff] = (await db.execute(sql`select id, full_name from school.staff where id = ${staffId}`)) as unknown as { id: string; full_name: string }[];
  if (!staff) throw new AdminInputError("That staff record is not in the copy of Bromcom.");
  if (user.bromcomStaffId === staff.id) return;
  const [other] = await db
    .select({ email: appUsers.email })
    .from(appUsers)
    .where(and(eq(appUsers.bromcomStaffId, staff.id), ne(appUsers.id, userId)));
  if (other) throw new AdminInputError(`${staff.full_name} is already linked to ${other.email}.`);
  // A person switched off because their old record left Bromcom gets access back with the new link.
  await db.update(appUsers).set({ bromcomStaffId: staff.id, active: true }).where(eq(appUsers.id, userId));
  await log(db, actor, user.email, "link", { from: user.bromcomStaffId, to: staff.id, staffName: staff.full_name });
}

/** Turn a person's access off (signed out within minutes) or back on. Admins in ADMIN_EMAILS and yourself excepted. */
export async function setBlocked(db: Db, actor: string, userId: number, blocked: boolean, adminEmailsEnv: string | undefined = process.env.ADMIN_EMAILS): Promise<void> {
  const user = await userOrThrow(db, userId);
  if (blocked) {
    if (user.email === normalizeEmail(actor)) throw new AdminInputError("You cannot turn off your own access.");
    if (parseAdminEmails(adminEmailsEnv).has(user.email)) throw new AdminInputError("This person is an admin through ADMIN_EMAILS in Railway. Take them off that list first.");
    if (user.blockedAt) return;
    await db.update(appUsers).set({ blockedAt: new Date(), blockedBy: normalizeEmail(actor) }).where(eq(appUsers.id, userId));
    await log(db, actor, user.email, "block");
  } else {
    if (!user.blockedAt) return;
    await db.update(appUsers).set({ blockedAt: null, blockedBy: null }).where(eq(appUsers.id, userId));
    await log(db, actor, user.email, "unblock");
  }
}

export async function recentChanges(db: Db, opts: { userEmail?: string; limit?: number } = {}): Promise<AdminChange[]> {
  const q = db.select().from(adminChanges);
  const rows = await (opts.userEmail ? q.where(eq(adminChanges.userEmail, normalizeEmail(opts.userEmail))) : q)
    .orderBy(desc(adminChanges.at), desc(adminChanges.id))
    .limit(opts.limit ?? 20);
  return rows;
}

export interface RoleOptions {
  departments: { id: string; name: string }[];
  subjects: { id: string; name: string; departmentId: string | null }[];
  yearGroups: { id: string; name: string }[];
}

/** What a head of department or head of section can be given. */
export async function roleOptions(db: Db): Promise<RoleOptions> {
  const departments = (await db.execute(sql`select id, name from school.departments order by name`)) as unknown as RoleOptions["departments"];
  const subjects = (await db.execute(sql`select id, name, department_id as "departmentId" from school.subjects order by name`)) as unknown as RoleOptions["subjects"];
  const yearGroups = (await db.execute(sql`select id, name from school.year_groups order by sort_order nulls last, name`)) as unknown as RoleOptions["yearGroups"];
  return { departments, subjects, yearGroups };
}

/** Staff records a person can be linked to: current staff, plus the one already linked. */
export async function staffOptions(db: Db, linkedId: string | null): Promise<{ id: string; name: string; current: boolean; linkedTo: string | null }[]> {
  return (await db.execute(
    sql`select s.id, s.full_name as name, s.current, (select u.email from app_users u where u.bromcom_staff_id = s.id limit 1) as "linkedTo"
        from school.staff s where s.current or s.id = ${linkedId ?? ""} order by s.full_name`,
  )) as unknown as { id: string; name: string; current: boolean; linkedTo: string | null }[];
}
