/**
 * App users: first-login matching to a Bromcom staff record, roles, and access refresh after sync.
 */
import { and, eq, isNotNull, notInArray, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { appUsers, bromcomStaff, bromcomStaffFlatView, type Role, userRoles } from "@/db/schema";
import { isAllowedEmail, normalizeEmail, parseAdminEmails } from "./domain";

export interface SessionUser {
  id: number;
  email: string;
  name: string | null;
  bromcomStaffId: string | null;
  roles: Role[];
  active: boolean;
}

/**
 * Find the Bromcom staff record for an email without assuming the email column's name:
 * any text value of the staff row equal to the email (case-insensitive). Exactly one match links;
 * zero or several leaves the user unlinked for an admin to fix. See DECISIONS.md D6.
 */
export async function matchStaffByEmail(db: Db, email: string): Promise<string | null> {
  const e = normalizeEmail(email);
  for (const table of [bromcomStaff, bromcomStaffFlatView]) {
    const rows = await db
      .select({ id: table.id })
      .from(table)
      .where(sql`exists (select 1 from jsonb_each_text(${table.data}) kv where lower(trim(kv.value)) = ${e})`)
      .limit(2);
    if (rows.length === 1) return rows[0].id;
    if (rows.length > 1) return null;
  }
  return null;
}

export async function loadSessionUser(db: Db, userId: number): Promise<SessionUser | null> {
  const [u] = await db.select().from(appUsers).where(eq(appUsers.id, userId));
  if (!u) return null;
  const roles = await db.select({ role: userRoles.role }).from(userRoles).where(eq(userRoles.userId, u.id));
  // Blocked on the Users page (D61): signed out at the next check, whatever else is true.
  return { id: u.id, email: u.email, name: u.name, bromcomStaffId: u.bromcomStaffId, roles: roles.map((r) => r.role), active: u.active && !u.blockedAt };
}

/**
 * Called on every successful Google sign-in. Creates the user on first login, links the staff
 * record if not yet linked, grants admin from ADMIN_EMAILS, and a default teacher role when linked.
 * Proper scope building from classes and departments happens in phase 3.
 */
export async function upsertUserOnLogin(
  db: Db,
  input: { email: string; name?: string | null },
  adminEmailsEnv: string | undefined = process.env.ADMIN_EMAILS,
): Promise<SessionUser> {
  const email = normalizeEmail(input.email);
  if (!isAllowedEmail(email)) throw new Error("This Google account is not allowed to sign in (only @bga.ge accounts, or addresses named in ALLOWED_EMAILS)");

  let [user] = await db.select().from(appUsers).where(eq(appUsers.email, email));
  if (!user) {
    [user] = await db
      .insert(appUsers)
      .values({ email, name: input.name ?? null })
      .onConflictDoNothing()
      .returning();
    if (!user) [user] = await db.select().from(appUsers).where(eq(appUsers.email, email));
  }

  const patch: Partial<typeof appUsers.$inferInsert> = { lastLoginAt: new Date() };
  if (!user.name && input.name) patch.name = input.name;
  // Match on first login, and again if access was removed (the staff record may have a new ID).
  // Never for a blocked user: only an admin turns their access back on (D61).
  if (!user.blockedAt && (!user.bromcomStaffId || !user.active)) {
    const staffId = await matchStaffByEmail(db, email);
    if (staffId) {
      patch.bromcomStaffId = staffId;
      patch.active = true;
    }
  }
  await db.update(appUsers).set(patch).where(eq(appUsers.id, user.id));
  const linked = patch.bromcomStaffId ?? user.bromcomStaffId;

  const grants: { role: Role; source: string }[] = [];
  if (parseAdminEmails(adminEmailsEnv).has(email)) grants.push({ role: "admin", source: "env" });
  if (linked) grants.push({ role: "teacher", source: "bromcom" });
  if (grants.length) {
    await db
      .insert(userRoles)
      .values(grants.map((g) => ({ userId: user.id, ...g })))
      .onConflictDoNothing();
  }

  return (await loadSessionUser(db, user.id))!;
}

/**
 * After a successful Staff sync: users whose linked staff record disappeared from Bromcom lose
 * access (spec section 8). Admins granted via ADMIN_EMAILS keep access.
 */
export async function refreshUserAccess(db: Db, adminEmailsEnv: string | undefined = process.env.ADMIN_EMAILS): Promise<number> {
  const admins = [...parseAdminEmails(adminEmailsEnv)];
  const staffIds = db.select({ id: bromcomStaff.id }).from(bromcomStaff);
  const conds = [eq(appUsers.active, true), isNotNull(appUsers.bromcomStaffId), notInArray(appUsers.bromcomStaffId, staffIds)];
  if (admins.length) conds.push(notInArray(appUsers.email, admins));
  const removed = await db.update(appUsers).set({ active: false }).where(and(...conds)).returning({ id: appUsers.id });
  return removed.length;
}
